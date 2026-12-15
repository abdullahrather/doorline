-- +goose Up
-- An organiser: a company, club or person that runs events.
CREATE TABLE organisations (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- Owners manage everything, managers venues and events, door staff only see events.
CREATE TABLE memberships (
    organisation_id uuid NOT NULL REFERENCES organisations ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('owner', 'manager', 'door_staff')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organisation_id, user_id)
);
CREATE INDEX memberships_user_id ON memberships (user_id);

-- An emailed invitation to join an organisation. Only a hash of the token is stored.
CREATE TABLE invitations (
    token_hash bytea PRIMARY KEY,
    organisation_id uuid NOT NULL REFERENCES organisations ON DELETE CASCADE,
    email text NOT NULL,
    role text NOT NULL CHECK (role IN ('owner', 'manager', 'door_staff')),
    invited_by uuid REFERENCES users ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL,
    accepted_at timestamptz
);
CREATE INDEX invitations_organisation_email ON invitations (organisation_id, email);

CREATE TABLE venues (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    organisation_id uuid NOT NULL REFERENCES organisations ON DELETE CASCADE,
    name text NOT NULL,
    address text NOT NULL,
    city text NOT NULL,
    -- ISO 3166-1 alpha-2, such as DE.
    country text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX venues_organisation_id ON venues (organisation_id);

CREATE TABLE events (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    organisation_id uuid NOT NULL REFERENCES organisations ON DELETE CASCADE,
    venue_id uuid NOT NULL REFERENCES venues,
    -- The public address, /events/<slug>. It stays the same when the name changes.
    slug text NOT NULL UNIQUE,
    name text NOT NULL,
    description text NOT NULL,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
    -- IANA time zone the times are shown in, such as Europe/Berlin.
    time_zone text NOT NULL,
    -- ISO 4217, such as EUR. Every ticket type of the event is priced in it.
    currency text NOT NULL,
    published_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_organisation_id ON events (organisation_id, starts_at);
CREATE INDEX events_venue_id ON events (venue_id);

CREATE TABLE ticket_types (
    id uuid PRIMARY KEY DEFAULT uuidv7(),
    event_id uuid NOT NULL REFERENCES events ON DELETE CASCADE,
    name text NOT NULL,
    description text NOT NULL,
    -- In the currency's minor unit: cents for EUR, yen for JPY.
    price_minor bigint NOT NULL CHECK (price_minor >= 0),
    quantity integer NOT NULL CHECK (quantity > 0),
    max_per_order integer NOT NULL CHECK (max_per_order > 0),
    -- Sales open and close at these times; open-ended when empty.
    sales_start timestamptz,
    sales_end timestamptz CHECK (sales_end > sales_start),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_types_event_id ON ticket_types (event_id);

-- +goose Down
DROP TABLE ticket_types;
DROP TABLE events;
DROP TABLE venues;
DROP TABLE invitations;
DROP TABLE memberships;
DROP TABLE organisations;
