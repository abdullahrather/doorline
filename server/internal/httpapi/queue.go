package httpapi

import (
	"context"
	"errors"

	"github.com/redis/go-redis/v9"

	"github.com/abdullahrather/doorline/server/internal/db"
	"github.com/abdullahrather/doorline/server/internal/queue"
)

func noWaitingRoom() NoWaitingRoomJSONResponse {
	return NoWaitingRoomJSONResponse{Code: "no_waiting_room", Message: "This event has no waiting room."}
}

// roomEvent is the published event with slug, and whether it was found; its rate is nil when it has no waiting room.
func (s *Server) roomEvent(ctx context.Context, slug string) (db.Event, bool, error) {
	row, err := s.queries().GetPublishedEvent(ctx, slug)
	if isNoRows(err) {
		return db.Event{}, false, nil
	}
	return row.Event, err == nil, err
}

func (s *Server) CreateQueueChallenge(ctx context.Context, request CreateQueueChallengeRequestObject) (CreateQueueChallengeResponseObject, error) {
	allowed, err := s.QueueLimit.Allow(ctx, "queue:"+clientIP(ctx))
	if err != nil {
		return nil, err
	}
	if !allowed {
		return CreateQueueChallenge429JSONResponse{tooMany()}, nil
	}
	event, found, err := s.roomEvent(ctx, request.Slug)
	switch {
	case err != nil:
		return nil, err
	case !found:
		return CreateQueueChallenge404JSONResponse{notFound()}, nil
	case event.AdmitPerMinute == nil:
		return CreateQueueChallenge409JSONResponse{noWaitingRoom()}, nil
	}
	challenge, err := s.Queue.Challenge(ctx, event.ID.String())
	if err != nil {
		return nil, err
	}
	return CreateQueueChallenge201JSONResponse{Challenge: challenge, Bits: s.Queue.ProofBits}, nil
}

func (s *Server) JoinQueue(ctx context.Context, request JoinQueueRequestObject) (JoinQueueResponseObject, error) {
	event, found, err := s.roomEvent(ctx, request.Slug)
	switch {
	case err != nil:
		return nil, err
	case !found:
		return JoinQueue404JSONResponse{notFound()}, nil
	case event.AdmitPerMinute == nil:
		return JoinQueue409JSONResponse{noWaitingRoom()}, nil
	}
	in := request.Body
	if len(in.Nonce) > 64 {
		return JoinQueue422JSONResponse{invalid(map[string]string{"nonce": "invalid"})}, nil
	}
	rate := int(*event.AdmitPerMinute)
	token, status, err := s.Queue.Join(ctx, event.ID.String(), rate, in.Challenge, in.Nonce)
	if errors.Is(err, queue.ErrProof) {
		return JoinQueue422JSONResponse{invalid(map[string]string{"nonce": "invalid"})}, nil
	}
	if err != nil {
		return nil, err
	}
	out := apiQueueStatus(status, rate)
	return JoinQueue201JSONResponse{Token: token, Admitted: out.Admitted, Ahead: out.Ahead, WaitSeconds: out.WaitSeconds}, nil
}

func (s *Server) GetQueuePlace(ctx context.Context, request GetQueuePlaceRequestObject) (GetQueuePlaceResponseObject, error) {
	event, found, err := s.roomEvent(ctx, request.Slug)
	switch {
	case err != nil:
		return nil, err
	case !found:
		return GetQueuePlace404JSONResponse{notFound()}, nil
	case event.AdmitPerMinute == nil:
		return GetQueuePlace409JSONResponse{noWaitingRoom()}, nil
	}
	rate := int(*event.AdmitPerMinute)
	status, err := s.Queue.Check(ctx, event.ID.String(), rate, request.Token)
	if errors.Is(err, redis.Nil) {
		return GetQueuePlace404JSONResponse{notFound()}, nil
	}
	if err != nil {
		return nil, err
	}
	return GetQueuePlace200JSONResponse(apiQueueStatus(status, rate)), nil
}

// letIn reports whether an order may go ahead: the event has no waiting room, or token is a buyer let in.
func (s *Server) letIn(ctx context.Context, event db.Event, token *string) (bool, error) {
	if event.AdmitPerMinute == nil {
		return true, nil
	}
	if token == nil {
		return false, nil
	}
	status, err := s.Queue.Check(ctx, event.ID.String(), int(*event.AdmitPerMinute), *token)
	if errors.Is(err, redis.Nil) {
		return false, nil
	}
	return status.In, err
}

func apiQueueStatus(s queue.Status, perMinute int) QueueStatus {
	if s.In {
		return QueueStatus{Admitted: true}
	}
	return QueueStatus{Ahead: int(s.Ahead), WaitSeconds: int(queue.Wait(s.Ahead, perMinute).Seconds())}
}
