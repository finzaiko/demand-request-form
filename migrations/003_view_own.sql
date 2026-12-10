-- Permission baru: melihat request yang dibuat sendiri
INSERT INTO permissions (code, name) VALUES ('request.view_own', 'View own requests (created by me)')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
  SELECT r.id, p.id FROM roles r, permissions p
  WHERE p.code = 'request.view_own' AND r.code IN ('admin', 'requestor', 'assignee')
ON CONFLICT DO NOTHING;

-- Nama permission & role dalam bahasa Inggris (untuk database yang sudah ada)
UPDATE permissions SET name = 'Create requests'                                             WHERE code = 'request.create';
UPDATE permissions SET name = 'View all requests'                                           WHERE code = 'request.view_all';
UPDATE permissions SET name = 'Manage all requests (edit, publish, assign, delete)'        WHERE code = 'request.edit_all';
UPDATE permissions SET name = 'Work on assigned requests (status, progress, notes, tags)'  WHERE code = 'request.work';
UPDATE permissions SET name = 'Manage department & tag masters'                             WHERE code = 'master.manage';
UPDATE permissions SET name = 'Manage users'                                                WHERE code = 'user.manage';
UPDATE permissions SET name = 'Manage roles & permissions'                                  WHERE code = 'role.manage';
UPDATE roles SET description = 'Full access to all features'                       WHERE code = 'admin'     AND is_system;
UPDATE roles SET description = 'Creates and manages own requests'                  WHERE code = 'requestor';
UPDATE roles SET description = 'Works on requests assigned to them'                WHERE code = 'assignee';

-- Log aktivitas lama
UPDATE request_activity SET message = 'Draft created'            WHERE kind = 'event' AND message = 'Draft dibuat';
UPDATE request_activity SET message = 'Request content updated'  WHERE kind = 'event' AND message = 'Isi request diperbarui';
UPDATE request_activity SET message = 'Published (revision 0)'   WHERE kind = 'event' AND message = 'Dipublish (revisi 0)';
UPDATE request_activity SET message = regexp_replace(message, '^Di-publish ulang \(revisi (\d+)\)$', 'Re-published (revision \1)') WHERE kind = 'event';
UPDATE request_activity SET message = regexp_replace(message, '^Lampiran ditambahkan: ', 'Attachment added: ') WHERE kind = 'event';
UPDATE request_activity SET message = regexp_replace(message, '^Lampiran dihapus: ', 'Attachment removed: ') WHERE kind = 'event';
