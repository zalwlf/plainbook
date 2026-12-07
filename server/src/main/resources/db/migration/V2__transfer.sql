-- 内部转账：两条账目（支出 + 收入）通过 transfer_group_id 成对关联。
-- 旧数据无转账，字段允许为空。

ALTER TABLE ledger_records ADD COLUMN transfer_group_id VARCHAR(40);

CREATE INDEX idx_ledger_records_transfer_group ON ledger_records (transfer_group_id);
