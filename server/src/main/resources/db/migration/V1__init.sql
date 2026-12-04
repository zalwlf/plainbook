-- 简记家庭账本 · 初始结构
-- 约定：主键为带前缀的字符串（usr_/fam_/mem_/tag_/rec_/rt_），金额两位小数，时间统一 UTC。

CREATE TABLE users (
    id            VARCHAR(36)  NOT NULL,
    username      VARCHAR(32)  NOT NULL,
    password_hash VARCHAR(100) NOT NULL,
    display_name  VARCHAR(24)  NOT NULL,
    created_at    TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    updated_at    TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    CONSTRAINT pk_users PRIMARY KEY (id),
    CONSTRAINT uk_users_username UNIQUE (username)
);

CREATE TABLE families (
    id          VARCHAR(36) NOT NULL,
    owner_id    VARCHAR(36) NOT NULL,
    name        VARCHAR(24) NOT NULL,
    invite_code VARCHAR(9)  NOT NULL,
    created_at  TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    updated_at  TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    CONSTRAINT pk_families PRIMARY KEY (id),
    CONSTRAINT uk_families_invite_code UNIQUE (invite_code),
    CONSTRAINT fk_families_owner FOREIGN KEY (owner_id) REFERENCES users (id)
);

CREATE TABLE family_members (
    id           VARCHAR(36) NOT NULL,
    family_id    VARCHAR(36) NOT NULL,
    user_id      VARCHAR(36) NOT NULL,
    display_name VARCHAR(24) NOT NULL,
    member_role  VARCHAR(16) NOT NULL,
    joined_at    TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    CONSTRAINT pk_family_members PRIMARY KEY (id),
    CONSTRAINT uk_family_members_family_user UNIQUE (family_id, user_id),
    CONSTRAINT fk_family_members_family FOREIGN KEY (family_id) REFERENCES families (id),
    CONSTRAINT fk_family_members_user FOREIGN KEY (user_id) REFERENCES users (id)
);

CREATE TABLE tags (
    id          VARCHAR(36) NOT NULL,
    family_id   VARCHAR(36) NOT NULL,
    record_type VARCHAR(16) NOT NULL,
    name        VARCHAR(24) NOT NULL,
    icon        VARCHAR(16) NOT NULL,
    color       VARCHAR(7)  NOT NULL,
    preset      BOOLEAN     NOT NULL,
    created_at  TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    CONSTRAINT pk_tags PRIMARY KEY (id),
    CONSTRAINT uk_tags_family_type_name UNIQUE (family_id, record_type, name),
    CONSTRAINT fk_tags_family FOREIGN KEY (family_id) REFERENCES families (id)
);

CREATE TABLE ledger_records (
    id          VARCHAR(36)   NOT NULL,
    family_id   VARCHAR(36)   NOT NULL,
    member_id   VARCHAR(36)   NOT NULL,
    tag_id      VARCHAR(36)   NOT NULL,
    record_type VARCHAR(16)   NOT NULL,
    amount      NUMERIC(14, 2) NOT NULL,
    record_date DATE          NOT NULL,
    note        VARCHAR(200)  NOT NULL,
    images      CLOB,
    created_at  TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    updated_at  TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    CONSTRAINT pk_ledger_records PRIMARY KEY (id),
    CONSTRAINT fk_ledger_records_family FOREIGN KEY (family_id) REFERENCES families (id),
    CONSTRAINT fk_ledger_records_member FOREIGN KEY (member_id) REFERENCES family_members (id),
    CONSTRAINT fk_ledger_records_tag FOREIGN KEY (tag_id) REFERENCES tags (id)
);

CREATE INDEX idx_ledger_records_family_date ON ledger_records (family_id, record_date);
CREATE INDEX idx_ledger_records_member ON ledger_records (member_id);
CREATE INDEX idx_ledger_records_tag ON ledger_records (tag_id);

CREATE TABLE refresh_tokens (
    id         VARCHAR(36) NOT NULL,
    user_id    VARCHAR(36) NOT NULL,
    token_hash VARCHAR(64) NOT NULL,
    issued_at  TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    expires_at TIMESTAMP(6) WITH TIME ZONE NOT NULL,
    revoked    BOOLEAN     NOT NULL,
    CONSTRAINT pk_refresh_tokens PRIMARY KEY (id),
    CONSTRAINT uk_refresh_tokens_hash UNIQUE (token_hash),
    CONSTRAINT fk_refresh_tokens_user FOREIGN KEY (user_id) REFERENCES users (id)
);

CREATE INDEX idx_refresh_tokens_user ON refresh_tokens (user_id);
