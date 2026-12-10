-- Nomor request: DR-YYMM-XXX (urut per bulan, di-reset tiap bulan)
CREATE TABLE request_counters (
  period      char(4) PRIMARY KEY,      -- YYMM
  last_value  int NOT NULL DEFAULT 0
);

ALTER TABLE requests ADD COLUMN request_no varchar(20);

-- Isi nomor untuk data yang sudah ada (berdasarkan bulan pembuatan, zona waktu Asia/Jakarta)
WITH n AS (
  SELECT id,
         to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYMM') AS ym,
         row_number() OVER (PARTITION BY to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYMM') ORDER BY id) AS rn
  FROM requests
)
UPDATE requests r
SET request_no = 'DR-' || n.ym || '-' || lpad(n.rn::text, 3, '0')
FROM n WHERE n.id = r.id;

INSERT INTO request_counters (period, last_value)
  SELECT substring(request_no FROM 4 FOR 4), max(substring(request_no FROM 9)::int)
  FROM requests GROUP BY 1;

ALTER TABLE requests ALTER COLUMN request_no SET NOT NULL;
ALTER TABLE requests ADD CONSTRAINT requests_request_no_key UNIQUE (request_no);
