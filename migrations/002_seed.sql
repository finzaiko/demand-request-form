INSERT INTO permissions (code, name) VALUES
  ('request.create',   'Create requests'),
  ('request.view_all', 'View all requests'),
  ('request.edit_all', 'Manage all requests (edit, publish, assign, delete)'),
  ('request.work',     'Work on assigned requests (status, progress, notes, tags)'),
  ('master.manage',    'Manage department & tag masters'),
  ('user.manage',      'Manage users'),
  ('role.manage',      'Manage roles & permissions');

INSERT INTO roles (code, name, description, is_system) VALUES
  ('admin',     'Project Admin', 'Full access to all features', true),
  ('requestor', 'Requestor',     'Creates and manages own requests', false),
  ('assignee',  'Assignee',      'Works on requests assigned to them', false);

INSERT INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r, permissions p WHERE r.code = 'admin';
INSERT INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r, permissions p
  WHERE r.code = 'requestor' AND p.code IN ('request.create');
INSERT INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r, permissions p
  WHERE r.code = 'assignee' AND p.code IN ('request.create','request.work');

-- Sample master data (editable from the Master menus)
INSERT INTO departments (code, name) VALUES
  ('IT',  'Information Technology'),
  ('OPS', 'Operations'),
  ('FIN', 'Finance'),
  ('HR',  'Human Resources');

INSERT INTO tags (name, color) VALUES
  ('Web',         '#2563eb'),
  ('Mobile',      '#7c3aed'),
  ('Integration', '#0891b2'),
  ('Report',      '#d97706'),
  ('Automation',  '#059669');
