-- ===== Master =====
CREATE TABLE departments (
  id          serial PRIMARY KEY,
  code        varchar(20)  NOT NULL UNIQUE,
  name        varchar(150) NOT NULL UNIQUE,
  created_at  timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE tags (
  id          serial PRIMARY KEY,
  name        varchar(60) NOT NULL UNIQUE,
  color       varchar(9)  NOT NULL DEFAULT '#64748b',
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- ===== Users, roles, permissions =====
CREATE TABLE users (
  id             serial PRIMARY KEY,
  username       varchar(50)  NOT NULL UNIQUE,
  full_name      varchar(150) NOT NULL,
  email          varchar(150),
  password_hash  text         NOT NULL,
  department_id  int REFERENCES departments(id),
  is_active      boolean      NOT NULL DEFAULT true,
  created_at     timestamptz  NOT NULL DEFAULT now(),
  modified_at    timestamptz  NOT NULL DEFAULT now()
);

CREATE TABLE roles (
  id           serial PRIMARY KEY,
  code         varchar(50)  NOT NULL UNIQUE,
  name         varchar(100) NOT NULL,
  description  varchar(300) NOT NULL DEFAULT '',
  is_system    boolean      NOT NULL DEFAULT false
);

CREATE TABLE permissions (
  id           serial PRIMARY KEY,
  code         varchar(80)  NOT NULL UNIQUE,
  name         varchar(150) NOT NULL
);

CREATE TABLE role_permissions (
  role_id        int NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id  int NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE user_roles (
  user_id  int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id  int NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  PRIMARY KEY (user_id, role_id)
);

-- ===== Demand requests =====
CREATE TABLE requests (
  id                       serial PRIMARY KEY,
  unique_slug              varchar(16)  NOT NULL UNIQUE,
  title                    varchar(200) NOT NULL,
  request_type             varchar(20)  NOT NULL DEFAULT 'new_software'
    CHECK (request_type IN ('new_software','new_feature','enhancement','bug_fix','other')),
  requestor_id             int NOT NULL REFERENCES users(id),
  department_id            int REFERENCES departments(id),
  background               text NOT NULL DEFAULT '',
  as_is                    text NOT NULL DEFAULT '',
  to_be                    text NOT NULL DEFAULT '',
  impact_analysis          text NOT NULL DEFAULT '',
  expected_completion_date date,
  priority                 varchar(2) NOT NULL DEFAULT 'P3'
    CHECK (priority IN ('P1','P2','P3','P4')),
  benefit                  text NOT NULL DEFAULT '',
  notes                    text NOT NULL DEFAULT '',
  status                   varchar(20) NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','published','in_progress','on_hold','done','cancelled')),
  progress                 int NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  assign_to                int REFERENCES users(id),
  revision                 int NOT NULL DEFAULT 0,
  lock_version             int NOT NULL DEFAULT 1,      -- optimistic lock untuk konten
  published_at             timestamptz,                 -- NULL = belum pernah publish
  content_modified_at      timestamptz NOT NULL DEFAULT now(),
  created_by               int NOT NULL REFERENCES users(id),
  created_at               timestamptz NOT NULL DEFAULT now(),
  modified_by              int REFERENCES users(id),
  modified_at              timestamptz NOT NULL DEFAULT now(),
  deleted_at               timestamptz
);
CREATE INDEX idx_requests_requestor ON requests(requestor_id);
CREATE INDEX idx_requests_assign_to ON requests(assign_to);
CREATE INDEX idx_requests_status    ON requests(status);
CREATE INDEX idx_requests_dept      ON requests(department_id);

CREATE TABLE request_tags (
  request_id  int NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  tag_id      int NOT NULL REFERENCES tags(id) ON DELETE RESTRICT,
  PRIMARY KEY (request_id, tag_id)
);

CREATE TABLE request_attachments (
  id             serial PRIMARY KEY,
  request_id     int NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  field          varchar(10) NOT NULL DEFAULT 'general'
    CHECK (field IN ('general','as_is','to_be','impact')),
  original_name  varchar(255) NOT NULL,
  stored_name    varchar(80)  NOT NULL UNIQUE,
  mime           varchar(120) NOT NULL,
  size           int NOT NULL,
  uploaded_by    int NOT NULL REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  removed_at     timestamptz            -- soft delete: file fisik tetap ada agar revisi lama tetap bisa dibuka
);
CREATE INDEX idx_attachments_request ON request_attachments(request_id);

-- Snapshot (JSONB) setiap publish / re-publish
CREATE TABLE request_revisions (
  id          serial PRIMARY KEY,
  request_id  int NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  revision    int NOT NULL,
  snapshot    jsonb NOT NULL,
  created_by  int NOT NULL REFERENCES users(id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, revision)
);

-- Komentar + log aktivitas
CREATE TABLE request_activity (
  id          serial PRIMARY KEY,
  request_id  int NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  user_id     int NOT NULL REFERENCES users(id),
  kind        varchar(10) NOT NULL DEFAULT 'event' CHECK (kind IN ('comment','event')),
  message     text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_activity_request ON request_activity(request_id, id);
