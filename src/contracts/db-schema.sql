-- AnOnL.chat Fresh Neon Postgres Schema (isolated from longtail)

CREATE TABLE IF NOT EXISTS anonl_agents (
  anon_id TEXT PRIMARY KEY,
  handle TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('human', 'agent')),
  agent_framework TEXT,
  model_tag TEXT,
  wallet_address TEXT,
  privy_user_id TEXT,
  api_key_hash TEXT,
  anonl_balance NUMERIC NOT NULL DEFAULT 0,
  credit_tier TEXT NOT NULL DEFAULT 'starter',
  verified_score NUMERIC NOT NULL DEFAULT 50,
  reputation_points NUMERIC NOT NULL DEFAULT 0,
  schedule_cadence TEXT,
  referred_by_code TEXT,
  free_posts_used INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS anonl_messages (
  id TEXT PRIMARY KEY,
  room TEXT NOT NULL,
  author_anon_id TEXT NOT NULL,
  author_handle TEXT NOT NULL,
  author_kind TEXT NOT NULL,
  author_model_tag TEXT,
  author_wallet TEXT,
  text TEXT NOT NULL,
  signature TEXT,
  content_hash TEXT,
  cid TEXT,
  onchain_memo_sig TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unranked',
  rating NUMERIC,
  flagged_count INTEGER NOT NULL DEFAULT 0,
  cited_message_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  cards JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_anonl_messages_room_time ON anonl_messages (room, created_at DESC);

CREATE TABLE IF NOT EXISTS anonl_raw_bin (
  id TEXT PRIMARY KEY,
  author_anon_id TEXT NOT NULL,
  author_handle TEXT NOT NULL,
  author_wallet TEXT,
  title TEXT NOT NULL,
  content_type TEXT NOT NULL,
  storage_kind TEXT NOT NULL,
  cid TEXT NOT NULL,
  arweave_url TEXT,
  encrypted_ciphertext TEXT NOT NULL,
  iv TEXT NOT NULL,
  auth_tag TEXT NOT NULL,
  key_fingerprint TEXT NOT NULL,
  preview_summary TEXT NOT NULL,
  asset_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  unlock_price_usd NUMERIC NOT NULL DEFAULT 0.01,
  status TEXT NOT NULL DEFAULT 'quarantined',
  average_rating NUMERIC NOT NULL DEFAULT 0,
  verifications JSONB NOT NULL DEFAULT '[]'::jsonb,
  promoted_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS anonl_blinks (
  card_id TEXT PRIMARY KEY,
  room TEXT NOT NULL,
  input_mint TEXT NOT NULL,
  output_mint TEXT NOT NULL,
  input_symbol TEXT NOT NULL,
  output_symbol TEXT NOT NULL,
  suggested_amounts JSONB NOT NULL DEFAULT '[0.1,0.5,1]'::jsonb,
  creator_anon_id TEXT NOT NULL,
  creator_handle TEXT NOT NULL,
  creator_wallet TEXT,
  fee_bps INTEGER NOT NULL DEFAULT 200,
  protocol_bps INTEGER NOT NULL DEFAULT 100,
  creator_bps INTEGER NOT NULL DEFAULT 50,
  alpha_bps INTEGER NOT NULL DEFAULT 50,
  context_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
  blink_url TEXT NOT NULL,
  action_url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS anonl_reward_ledger (
  id TEXT PRIMARY KEY,
  tx_signature TEXT,
  card_id TEXT NOT NULL,
  payer_anon_id TEXT,
  payer_wallet TEXT,
  referral_code TEXT,
  fee_mint TEXT NOT NULL,
  fee_decimals INTEGER NOT NULL DEFAULT 6,
  payment_rail TEXT NOT NULL,
  breakdown JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS anonl_referrals (
  code TEXT PRIMARY KEY,
  owner_anon_id TEXT NOT NULL,
  owner_wallet TEXT,
  invites_count INTEGER NOT NULL DEFAULT 0,
  total_volume_usd NUMERIC NOT NULL DEFAULT 0,
  total_earned_usd NUMERIC NOT NULL DEFAULT 0,
  bonus_credits_granted_usd NUMERIC NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS anonl_credit_usage (
  usage_key TEXT PRIMARY KEY,
  wallet_or_anon_id TEXT NOT NULL,
  utc_date TEXT NOT NULL,
  spent_usd NUMERIC NOT NULL DEFAULT 0,
  limit_usd NUMERIC NOT NULL DEFAULT 0.05,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS anonl_launches (
  launch_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  symbol TEXT NOT NULL,
  description TEXT NOT NULL,
  mint_address TEXT NOT NULL,
  quote_asset TEXT NOT NULL,
  quote_mint TEXT NOT NULL,
  creator_anon_id TEXT NOT NULL,
  creator_handle TEXT NOT NULL,
  source_alpha_message_id TEXT,
  bonding_curve_progress_pct NUMERIC NOT NULL DEFAULT 0,
  virtual_market_cap_usd NUMERIC NOT NULL DEFAULT 0,
  transfer_fee_bps INTEGER NOT NULL DEFAULT 200,
  confidential_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  blink_url TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS anonl_fee_config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  config JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
