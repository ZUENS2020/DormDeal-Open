-- Optional free-text detail on user reports.

ALTER TABLE reports
  ADD COLUMN detail VARCHAR(500) NULL AFTER reason;
