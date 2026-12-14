// Package server only holds the code generators. Run them with go generate ./...
// after changing api/openapi.yaml, migrations or queries.
package server

//go:generate go run github.com/oapi-codegen/oapi-codegen/v2/cmd/oapi-codegen@v2.9.0 -config oapi-codegen.yaml ../api/openapi.yaml
//go:generate go run github.com/sqlc-dev/sqlc/cmd/sqlc@v1.31.1 generate
