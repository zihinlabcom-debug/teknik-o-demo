# T154 — A1 Veritabanı Temeli: Hazırlık Raporu

Tarih: 2026-12-12 · Dal: `codex/t112-native-mobile` · Bağlı rapor: `T154_FARK_ANALIZI_VE_KONTROLLU_GELISTIRME_PLANI.md` (Revizyon 2)

**Durum: Yalnızca plan.** Bu çalışmada yapılmayanlar:
- migration dosyası oluşturma veya uygulama,
- kaynak kod değişikliği,
- veritabanına yazma,
- Sandbox çağrısı,
- commit, push veya deploy,
- gizli anahtar okuma.

Aşağıdaki SQL yalnızca **taslaktır** ve repoda dosya olarak bulunmaz.

---

## 0. A1'in amacı ve sınırı

A1 pazaryeri finansının **veri temelini** kurar; çalışan sisteme davranış olarak hiçbir etkisi olmaz:

- **Yeni:** 4 tablo, 2 okuma fonksiyonu, `finance_runtime_config` tablosuna 1 eklemeli sütun ve 1 kısıt.
- **Değişmeyenler:**
  - mevcut tabloların sütunları ve kısıtları (eklenen sütun ve kısıt dışında),
  - RPC'ler, tetikleyiciler, yetkiler,
  - `finance_iyzico_operations`, claim RPC'si, defter hesapları.
- **Yazıcı yok:** A1'de yeni tablolara yazan RPC bulunmaz. Tablolar A1 sonunda boştur; komisyon politikası tablosunda yalnızca karar satırı vardır. Yazıcılar A3 ve A5'te gelir.
- **Kip:** `merchant_model` varsayılan değeri `'standard'`. Pazaryeri kipi A1'de açılmaz.

---

## 1. Kesin dosya bazlı izin listesi (allowlist)

| # | Dosya | İşlem | İçerik |
|---|---|---|---|
| 1 | `supabase/migrations/20261212100000_t154_a1_marketplace_foundation.sql` | **Yeni** | §2 taslağı |
| 2 | `supabase/hosted-test/rollback/20261212100000_t154_a1_marketplace_foundation.rollback.sql` | **Yeni** | §5 geri dönüş betiği (T152 adlandırma kuralı) |
| 3 | `supabase/tests/t154_a1_marketplace_foundation_integration.sql` | **Yeni** | Tek kullanımlık PostgreSQL entegrasyon testi (§6.2) |
| 4 | `tests/t154-a1-marketplace-foundation.test.mjs` | **Yeni** | Çevrimdışı statik test ve koruma dry-run (§6.1) |
| 5 | `tests/t151-db-alignment.test.mjs` | **Değişir (dar)** | Yalnızca `PENDING_AFTER_HEAD` sabitine yeni dosya adı ve test başlığındaki sayı (105 → 106). Satır 44–48. Gerekçe: test, migration dosyası sayısını birebir doğruluyor; yeni dosya eklenince bu satırlar güncellenmezse kırılır. |

**A1 kapsamında dokunulmayacaklar:**
- `supabase/hosted-test/history-manifest.json` ve `history/*.json`: yalnızca TEST'e uygulama anında güncellenir (ayrı onay).
- Mevcut bütün migration dosyaları.
- `apps/**`, `src/**`, `mobile/**`.
- `scripts/t151-migration-guard.mjs`.

**Sürüm numarası:** `20261212100000`. Uygulanmış en son sürüm (`20261211160000`) ile T151 kuralı "head'den büyük ve sıralı" sağlanıyor. Kesin değer, dosya oluşturulduğu gün yeniden kontrol edilir.

---

## 2. Migration taslağı ve tablo yapıları

### 2.1 Tasarım kararları
- **Para:** Tutarlar `bigint` kuruş (`*_minor`). Mevcut `numeric(12,2)` sütunlarına dokunulmaz; dönüşüm A2 ve A5 kodunda tek fonksiyonla yapılır.
- **Ortam:** Her satırda `environment in ('sandbox','live')`. Ortamlar arası bağ, tetikleyiciyle reddedilir.
- **Kişisel veri:** Ham TCKN, IBAN veya VKN için **sütun yoktur**. Yalnızca isteğe bağlı `iban_last4` ve `identity_last4` vardır; tam 4 rakam kısıtı ile korunur.
- **Fonksiyonlar:** Hepsi `security definer set search_path=''`. Kilit almayan okuma fonksiyonları `stable`. Bu, T147 B1 testi ("kilitleyen fonksiyon STABLE olamaz") ve T151/T152 korumasıyla uyumlu.
- **Yetki:** Bütün yeni tablolarda RLS açık ve politika yok. `public`, `anon`, `authenticated` ve `service_role` rollerinden her yetki alınır; `service_role` rolüne yalnızca `select` verilir. Bu, mevcut `finance_*` ve `t100_*` tablolarıyla aynı desen.

### 2.2 SQL taslağı

```sql
-- T154 A1 — iyzico marketplace data foundation. ADDITIVE ONLY.
-- No existing table/constraint/function/trigger/grant is altered except the single
-- additive column + check on finance_runtime_config. No writer RPC. No data rewrite.
begin;

-- 0. Preconditions (fail closed) -------------------------------------------------
do $$
begin
  if to_regclass('public.finance_runtime_config') is null
     or to_regclass('public.finance_payment_intents') is null
     or to_regclass('public.t100_finalizations') is null
     or to_regclass('public.service_jobs') is null
     or to_regprocedure('public.finance_audit_rows_append_only()') is null
     or to_regprocedure('public.stage10_active_role(uuid,text)') is null
  then raise exception 'T154 A1: prerequisite missing'; end if;
  if exists(select 1 from information_schema.columns where table_schema='public'
            and table_name='finance_runtime_config' and column_name='merchant_model')
     or to_regclass('public.finance_submerchants') is not null
  then raise exception 'T154 A1: already applied'; end if;
end $$;

-- 1. Merchant model flag (default keeps today's behaviour) -----------------------
alter table public.finance_runtime_config
  add column merchant_model text not null default 'standard',
  add constraint finance_runtime_config_merchant_model_check
    check (merchant_model in ('standard','marketplace')),
  add constraint finance_runtime_marketplace_provider_check
    check (merchant_model='standard' or provider='iyzico');

-- 2. Commission policy (single source, versioned, append-only) -------------------
create table public.finance_commission_policies(
  version            integer primary key check (version>0),
  technician_bps     integer not null check (technician_bps between 0 and 10000),
  platform_bps       integer generated always as (10000-technician_bps) stored,
  rounding_rule      text not null check (rounding_rule in ('half_up_technician')),
  scope              text not null default 'all_service_categories'
                       check (scope='all_service_categories'),
  effective_from     timestamptz not null,
  decision_reference text not null check (length(decision_reference) between 8 and 200),
  approved_by        uuid references public.users(id) on delete no action,
  created_at         timestamptz not null default clock_timestamp()
);
create trigger finance_commission_policies_append_only
  before update or delete on public.finance_commission_policies
  for each row execute function public.finance_audit_rows_append_only();
-- Decision row (user decision 2026-12-12). rounding_rule awaits decision §7-K1.
insert into public.finance_commission_policies
  (version,technician_bps,rounding_rule,effective_from,decision_reference)
values (1,7000,'half_up_technician','2026-12-12 00:00:00+03','user-decision-2026-12-12-T154-commission-70-30');

-- 3. Sub-merchants (platform + technician); no raw PII columns -------------------
create table public.finance_submerchants(
  id                   uuid primary key default gen_random_uuid(),
  environment          text not null check (environment in ('sandbox','live')),
  role                 text not null check (role in ('platform','technician')),
  user_id              uuid references public.users(id) on delete no action,
  external_id          text not null check (external_id ~ '^hp-(platform|tech)-[A-Za-z0-9-]{1,80}$'),
  submerchant_type     text not null check (submerchant_type in
                         ('PERSONAL','PRIVATE_COMPANY','LIMITED_OR_JOINT_STOCK_COMPANY')),
  submerchant_key      text check (submerchant_key is null or length(submerchant_key) between 1 and 200),
  status               text not null default 'draft' check (status in
                         ('draft','submitted','active','rejected','needs_update','disabled')),
  iban_last4           text check (iban_last4 is null or iban_last4 ~ '^[0-9]{4}$'),
  identity_last4       text check (identity_last4 is null or identity_last4 ~ '^[0-9]{4}$'),
  last_verified_at     timestamptz,
  verified_evidence_operation_id text check (verified_evidence_operation_id is null
                         or verified_evidence_operation_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
  revision             integer not null default 1 check (revision>0),
  created_at           timestamptz not null default clock_timestamp(),
  updated_at           timestamptz not null default clock_timestamp(),
  constraint finance_submerchants_role_user_check check (
    (role='platform' and user_id is null) or (role='technician' and user_id is not null)),
  constraint finance_submerchants_active_check check (
    status<>'active' or (submerchant_key is not null and last_verified_at is not null)),
  constraint finance_submerchants_external_uq unique (environment,external_id)
);
create unique index finance_submerchants_key_uq
  on public.finance_submerchants(environment,submerchant_key) where submerchant_key is not null;
create unique index finance_submerchants_technician_uq
  on public.finance_submerchants(environment,user_id) where role='technician';
create unique index finance_submerchants_one_active_platform_uq
  on public.finance_submerchants(environment) where role='platform' and status='active';

create function public.t154_guard_submerchant() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='DELETE' then raise exception 'T154 sub-merchant rows are never deleted'; end if;
  if tg_op='INSERT' then
    if new.role='technician' and not public.stage10_active_role(new.user_id,'technician') then
      raise exception 'T154 sub-merchant user must be an active technician'; end if;
    new.revision:=1; new.created_at:=clock_timestamp(); new.updated_at:=new.created_at;
    return new;
  end if;
  -- identity of a sub-merchant never changes
  if new.id<>old.id or new.environment<>old.environment or new.role<>old.role
     or new.user_id is distinct from old.user_id or new.external_id<>old.external_id
     or new.submerchant_type<>old.submerchant_type
     or (old.submerchant_key is not null and new.submerchant_key is distinct from old.submerchant_key)
  then raise exception 'T154 sub-merchant identity is immutable'; end if;
  new.revision:=old.revision+1; new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
  return new;
end $$;
create trigger finance_submerchants_guard before insert or update or delete
  on public.finance_submerchants for each row execute function public.t154_guard_submerchant();

-- 4. Provider payment items (one per successfully authorized intent) -------------
create table public.finance_payment_items(
  id                        uuid primary key default gen_random_uuid(),
  intent_id                 uuid not null,
  service_request_id        uuid not null,
  environment               text not null check (environment in ('sandbox','live')),
  payment_id                text not null check (length(payment_id) between 1 and 200),
  payment_transaction_id    text not null check (length(payment_transaction_id) between 1 and 200),
  item_price_minor          bigint not null check (item_price_minor>0),
  paid_price_minor          bigint not null default 0 check (paid_price_minor>=0),
  initial_submerchant_id    uuid not null references public.finance_submerchants(id) on delete no action,
  initial_submerchant_price_minor bigint not null check (initial_submerchant_price_minor=0),
  provider_transaction_status smallint check (provider_transaction_status in (-1,0,1,2)),
  approved_at               timestamptz,
  revision                  integer not null default 1 check (revision>0),
  created_at                timestamptz not null default clock_timestamp(),
  updated_at                timestamptz not null default clock_timestamp(),
  constraint finance_payment_items_intent_fk foreign key (intent_id,service_request_id)
    references public.finance_payment_intents(id,service_request_id) on delete no action,
  constraint finance_payment_items_intent_uq unique (intent_id),
  constraint finance_payment_items_ptx_uq unique (environment,payment_transaction_id),
  constraint finance_payment_items_paid_check check (paid_price_minor<=item_price_minor),
  constraint finance_payment_items_approved_check check (
    (approved_at is null) = (provider_transaction_status is distinct from 2))
);

create function public.t154_guard_payment_item() returns trigger
language plpgsql security definer set search_path='' as $$
declare i public.finance_payment_intents%rowtype; s public.finance_submerchants%rowtype;
begin
  if tg_op='DELETE' then raise exception 'T154 payment items are never deleted'; end if;
  if tg_op='INSERT' then
    select * into i from public.finance_payment_intents where id=new.intent_id;
    select * into s from public.finance_submerchants where id=new.initial_submerchant_id;
    if i.id is null or i.provider<>'iyzico' or i.environment<>new.environment
       or s.id is null or s.role<>'platform' or s.environment<>new.environment
    then raise exception 'T154 payment item scope mismatch'; end if;
    new.revision:=1; new.created_at:=clock_timestamp(); new.updated_at:=new.created_at;
    return new;
  end if;
  if new.id<>old.id or new.intent_id<>old.intent_id or new.service_request_id<>old.service_request_id
     or new.environment<>old.environment or new.payment_id<>old.payment_id
     or new.payment_transaction_id<>old.payment_transaction_id
     or new.item_price_minor<>old.item_price_minor
     or new.initial_submerchant_id<>old.initial_submerchant_id
     or new.initial_submerchant_price_minor<>old.initial_submerchant_price_minor
  then raise exception 'T154 payment item identity is immutable'; end if;
  -- captured amount is set once (0 -> captured) and never moves
  if old.paid_price_minor<>0 and new.paid_price_minor<>old.paid_price_minor then
    raise exception 'T154 payment item paid amount is final'; end if;
  -- approval is terminal (iyzico 5223: approved items cannot be updated)
  if old.provider_transaction_status=2 and new.provider_transaction_status is distinct from 2 then
    raise exception 'T154 approved payment item is final'; end if;
  new.revision:=old.revision+1; new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
  return new;
end $$;
create trigger finance_payment_items_guard before insert or update or delete
  on public.finance_payment_items for each row execute function public.t154_guard_payment_item();

-- 5. Payout assignments (who gets what for one item; revisioned) -----------------
create table public.finance_payout_assignments(
  id                        uuid primary key default gen_random_uuid(),
  item_id                   uuid not null references public.finance_payment_items(id) on delete no action,
  finalization_id           uuid not null references public.t100_finalizations(id) on delete no action,
  job_id                    uuid not null references public.service_jobs(id) on delete no action,
  technician_id             uuid not null references public.users(id) on delete no action,
  target_submerchant_id     uuid not null references public.finance_submerchants(id) on delete no action,
  policy_version            integer not null references public.finance_commission_policies(version) on delete no action,
  paid_minor                bigint not null check (paid_minor>0),
  technician_minor          bigint not null check (technician_minor>=0),
  platform_minor            bigint not null check (platform_minor>=0),
  submerchant_price_minor   bigint not null check (submerchant_price_minor>=0),
  state                     text not null default 'planned' check (state in
    ('planned','updating','updated','verified','approving','approved','blocked','failed','superseded')),
  assignment_revision       integer not null check (assignment_revision>0),
  update_operation_id       text check (update_operation_id is null or update_operation_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
  verified_evidence_operation_id text check (verified_evidence_operation_id is null
                              or verified_evidence_operation_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
  verified_at               timestamptz,
  approve_operation_id      text check (approve_operation_id is null or approve_operation_id ~ '^[A-Za-z0-9:_-]{8,128}$'),
  approved_at               timestamptz,
  block_code                text check (block_code is null or block_code ~ '^[a-z0-9_]{3,100}$'),
  created_at                timestamptz not null default clock_timestamp(),
  updated_at                timestamptz not null default clock_timestamp(),
  constraint finance_payout_split_check check (technician_minor+platform_minor=paid_minor),
  constraint finance_payout_item_revision_uq unique (item_id,assignment_revision),
  constraint finance_payout_verified_check check (
    state not in ('verified','approving','approved')
    or (verified_evidence_operation_id is not null and verified_at is not null)),
  constraint finance_payout_approved_check check ((state='approved')=(approved_at is not null)),
  constraint finance_payout_blocked_check check ((state in ('blocked','failed'))=(block_code is not null))
);
-- At most one live assignment per item; history rows are 'superseded'/'failed'.
create unique index finance_payout_one_live_uq on public.finance_payout_assignments(item_id)
  where state not in ('superseded','failed');

create function public.t154_guard_payout_assignment() returns trigger
language plpgsql security definer set search_path='' as $$
declare it public.finance_payment_items%rowtype; f public.t100_finalizations%rowtype;
  j public.service_jobs%rowtype; s public.finance_submerchants%rowtype;
begin
  if tg_op='DELETE' then raise exception 'T154 payout assignments are never deleted'; end if;
  if tg_op='INSERT' then
    select * into it from public.finance_payment_items where id=new.item_id;
    select * into f  from public.t100_finalizations where id=new.finalization_id;
    select * into j  from public.service_jobs where id=new.job_id;
    select * into s  from public.finance_submerchants where id=new.target_submerchant_id;
    -- the target is derived from the finalized job's technician; never the platform
    if it.id is null or f.id is null or j.id is null or s.id is null
       or f.service_request_id<>it.service_request_id or f.job_id is distinct from new.job_id
       or j.service_request_id<>it.service_request_id or j.technician_id<>new.technician_id
       or s.role<>'technician' or s.user_id<>new.technician_id or s.environment<>it.environment
       or new.paid_minor>it.item_price_minor
    then raise exception 'T154 payout assignment scope mismatch'; end if;
    if new.state<>'planned' then raise exception 'T154 payout assignment must start planned'; end if;
    new.created_at:=clock_timestamp(); new.updated_at:=new.created_at;
    return new;
  end if;
  if new.id<>old.id or new.item_id<>old.item_id or new.finalization_id<>old.finalization_id
     or new.job_id<>old.job_id or new.technician_id<>old.technician_id
     or new.target_submerchant_id<>old.target_submerchant_id or new.policy_version<>old.policy_version
     or new.paid_minor<>old.paid_minor or new.technician_minor<>old.technician_minor
     or new.platform_minor<>old.platform_minor or new.submerchant_price_minor<>old.submerchant_price_minor
     or new.assignment_revision<>old.assignment_revision
  then raise exception 'T154 payout assignment target and amounts are immutable; supersede instead'; end if;
  -- forward-only state machine
  if not (old.state=new.state
     or (old.state,new.state) in (('planned','updating'),('updating','updated'),('updating','failed'),
        ('updated','verified'),('updated','blocked'),('verified','approving'),('approving','approved'),
        ('approving','blocked'),('approving','failed'),('planned','superseded'),('updating','superseded'),
        ('updated','superseded'),('verified','superseded'),('blocked','superseded'),('updated','updating')))
  then raise exception 'T154 payout assignment transition % -> % refused',old.state,new.state; end if;
  if old.state='approved' then raise exception 'T154 approved payout assignment is final'; end if;
  new.updated_at:=clock_timestamp(); new.created_at:=old.created_at;
  return new;
end $$;
create trigger finance_payout_assignments_guard before insert or update or delete
  on public.finance_payout_assignments for each row execute function public.t154_guard_payout_assignment();

-- 6. Central commission calculation (read-only; no locks => STABLE is safe) -------
create function public.finance_active_commission_policy(p_at timestamptz default clock_timestamp())
returns integer language sql stable security definer set search_path='' as $$
  select version from public.finance_commission_policies
  where effective_from<=p_at order by effective_from desc, version desc limit 1
$$;

create function public.finance_marketplace_split(p_total_minor bigint, p_policy_version integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare p public.finance_commission_policies%rowtype; tech bigint;
begin
  if p_total_minor is null or p_total_minor<=0 or p_total_minor>99999999999999 then
    raise exception 'T154 split amount invalid'; end if;
  select * into p from public.finance_commission_policies where version=p_policy_version;
  if p.version is null or p.rounding_rule<>'half_up_technician' then
    raise exception 'T154 commission policy unavailable'; end if;
  -- integer half-up; equals T100 round(total_minor*0.70) for bps=7000
  tech:=(p_total_minor*p.technician_bps+5000)/10000;
  return jsonb_build_object('policyVersion',p.version,'technicianBps',p.technician_bps,
    'totalMinor',p_total_minor,'technicianMinor',tech,'platformMinor',p_total_minor-tech);
end $$;

-- 7. Privileges: same pattern as finance_* / t100_* ------------------------------
alter table public.finance_commission_policies enable row level security;
alter table public.finance_submerchants        enable row level security;
alter table public.finance_payment_items       enable row level security;
alter table public.finance_payout_assignments  enable row level security;
revoke all on public.finance_commission_policies,public.finance_submerchants,
  public.finance_payment_items,public.finance_payout_assignments
  from public,anon,authenticated,service_role;
grant select on public.finance_commission_policies,public.finance_submerchants,
  public.finance_payment_items,public.finance_payout_assignments to service_role;

revoke all on function public.t154_guard_submerchant(),public.t154_guard_payment_item(),
  public.t154_guard_payout_assignment() from public,anon,authenticated,service_role;
revoke all on function public.finance_active_commission_policy(timestamptz),
  public.finance_marketplace_split(bigint,integer) from public,anon,authenticated;
grant execute on function public.finance_active_commission_policy(timestamptz),
  public.finance_marketplace_split(bigint,integer) to service_role;

-- 8. Self-check (raises on residue) ----------------------------------------------
do $$
begin
  if (select merchant_model from public.finance_runtime_config where id=1)<>'standard' then
    raise exception 'T154 A1 self-check: runtime must stay standard'; end if;
  if exists(select 1 from public.finance_submerchants) or exists(select 1 from public.finance_payment_items)
     or exists(select 1 from public.finance_payout_assignments) then
    raise exception 'T154 A1 self-check: new tables must be empty'; end if;
  if (public.finance_marketplace_split(100,1)->>'technicianMinor')::bigint<>70
     or (public.finance_marketplace_split(5,1)->>'technicianMinor')::bigint<>4 then
    raise exception 'T154 A1 self-check: split mismatch'; end if;
  if has_table_privilege('anon','public.finance_submerchants','SELECT')
     or has_table_privilege('authenticated','public.finance_payout_assignments','SELECT')
     or has_table_privilege('service_role','public.finance_payment_items','INSERT') then
    raise exception 'T154 A1 self-check: privilege residue'; end if;
end $$;

commit;
```

**Taslak notları:**
- `finance_payout_assignments` satırları değiştirilemez. Teknisyen veya tutar değişirse eski satır `superseded` yapılır ve yeni revizyon açılır. Tek "canlı" satır, kısmi benzersiz indeksle garanti edilir.
- `('updated','updating')` geçişi belirsiz `item_update` sonrasında aynı hedefle tekrar içindir. Hedef değişmez.
- Varlık doğrulaması tetikleyicide, **durum kapıları** A5 claim RPC'sinde yapılır: T100 `verified`, imzalı POST_AUTH, açık finansal uyuşmazlık yok.
- `finance_audit_rows_append_only()` mevcut fonksiyondur. Yalnızca yeni tablonun tetikleyicisinde **kullanılır**, değiştirilmez.

---

## 3. Mevcut veritabanı ve RPC'lere etki analizi

| Mevcut nesne | A1'in dokunuşu | Etki | Kanıt / gerekçe |
|---|---|---|---|
| `finance_runtime_config` | Sütun `merchant_model` (varsayılan `'standard'`) + 2 `check` | Var olan tek satır `'standard'` alır; davranış değişmez | Tablo tek satırlık (`id=1`). Migration'larda tek `insert` var ve sütunlar adıyla yazılmış (`20261011215411…:37`; grep ile doğrulandı). |
| `%rowtype` ile okuyan fonksiyonlar | Yok (dolaylı) | `select * into v_config` kalıbı yeni sütunu sorunsuz alır | `20261014193758…:193-207`, `20261025084022…:60-69`, `20261025191958…:337-341`, `20261210113828…`, `20261211120000…`. Konumsal `insert` veya `values` yok. **Risk:** açık oturumlarda önbelleğe alınmış plan geçersiz olur ve tek seferlik yeniden derleme yapılır. Uygulama sakin bir pencerede yapılmalı (düşük risk). |
| `finance_iyzico_integration_status()` | Yok | Yeni alanı döndürmez; A2'de ele alınır | A1 kodu bayrağı okumaz. |
| `finance_payment_intents` | Yok (yalnızca FK hedefi) | `on delete no action` FK; intent silinmesi zaten yasak | Bileşik benzersiz anahtar `finance_intents_id_request_key` mevcut (`20261011215411…:255`). |
| `t100_finalizations`, `service_jobs`, `users` | Yok (FK hedefi) | Yeni FK'lar yalnızca boş yeni tablolardan; mevcut satırlarda kilit veya doğrulama yükü yok | — |
| `finance_iyzico_operations`, `finance_iyzico_claim_operation` (T145 zinciri) | **Yok** | — | A2 ve A5'e ertelendi. |
| `finance_ledger_entries` hesap kısıtı | **Yok** | — | A5'e ertelendi. |
| `t100_distribution_simulations` | **Yok** | Standart model simülasyonu aynen sürer | Kısıt `round(total_minor*0.70)` ile `finance_marketplace_split` aynı sonucu verir (§6.2 T-S3). |
| `finance_audit_rows_append_only()` | Yeni tablodaki tetikleyicide çağrılır | Fonksiyon değişmez | `20261011215411…:326-331` |
| `stage10_active_role(uuid,text)` | Yeni tetikleyicide çağrılır | Değişmez | `20261009121000…:4-7` |
| T151/T152 koruması | Yeni migration ve geri alma dosyası | Kurallara uyar: sürüm head'den büyük, referans veri eklemesi yok (`REFERENCE_TABLES` düzenli ifadesi `finance_*` tablolarını kapsamıyor), RLS açık, `SECURITY DEFINER` fonksiyonlarda `search_path` var | `scripts/t151-migration-guard.mjs:26,59-73,105-107` |
| T152 varsayılan yetkileri | Yok | Yeni tablolar T152'nin `alter default privileges` ayarıyla bakım yetkisi almadan oluşur; açık `revoke` ayrıca yapılır | `20261211160000_t152…:30` |
| Testler | `t151-db-alignment` sayım testi | Güncellenmezse kırılır → allowlist #5 | `tests/t151-db-alignment.test.mjs:44-48` |
| Testler | `t147-finance-regressions` B1 | Kilit alan fonksiyon `stable` olamaz. A1 okuma fonksiyonları kilit almaz; tetikleyiciler `volatile` (varsayılan) | `tests/t147-finance-regressions.test.mjs:49-53` |

**Sonuç:** A1, mevcut finans akışlarının (T100–T149) hiçbir yürütme yolunu değiştirmez. Etkilenen tek mevcut nesne, varsayılanla eklenen bir sütundur.

---

## 4. RLS ve yetki kontrolleri

| Nesne | `anon` | `authenticated` | `service_role` | Yazma |
|---|---|---|---|---|
| 4 yeni tablo | yok | yok | yalnızca `SELECT` | A1'de hiç kimse (yalnızca migration sahibi). A3 ve A5'te yalnızca `SECURITY DEFINER` RPC'ler. |
| RLS | açık, politika yok (tam ret) | — | — | — |
| `t154_guard_*` (tetikleyici) | yok | yok | yok | — |
| `finance_active_commission_policy`, `finance_marketplace_split` | yok | yok | `EXECUTE` | Yalnızca okuma |

- Usta kendi alt üye durumunu ancak A3'te eklenecek, sahipliği doğrulayan bir RPC ile ve maskeli alanlarla görür. Tabloya doğrudan erişim verilmez.
- `submerchant_key` istemciye hiçbir yoldan dönmez.
- Hassas kişisel veri tutulmadığı için şifreleme anahtarı gerekmez. Ham veri için sütun olmaması, sızmayı yapısal olarak engeller.

---

## 5. Geri dönüş planı

**Katmanlar:**
1. **Bayrak:** `merchant_model` zaten `'standard'`. A1 sonrası davranış farkı olmadığı için normalde geri almaya gerek yoktur.
2. **Şema geri alma** (`…rollback.sql`). Hedef korumalı ve tek işlem (transaction) içinde çalışır. **Veri silmez; dolu tabloyu düşürmeyi reddeder.**

```sql
-- T154 A1 rollback. Refuses unless the A1 objects are still empty / standard.
begin;
do $$
begin
  if to_regclass('public.finance_submerchants') is null then raise exception 'T154 A1 rollback: not applied'; end if;
  if exists(select 1 from public.finance_submerchants) or exists(select 1 from public.finance_payment_items)
     or exists(select 1 from public.finance_payout_assignments)
     or exists(select 1 from public.finance_commission_policies where version<>1)
     or exists(select 1 from public.finance_runtime_config where merchant_model<>'standard')
  then raise exception 'T154 A1 rollback refused: marketplace data or flag present; disable via flag instead'; end if;
end $$;
drop function public.finance_marketplace_split(bigint,integer);
drop function public.finance_active_commission_policy(timestamptz);
drop table public.finance_payout_assignments;   -- triggers drop with table
drop table public.finance_payment_items;
drop table public.finance_submerchants;
drop table public.finance_commission_policies;
drop function public.t154_guard_payout_assignment();
drop function public.t154_guard_payment_item();
drop function public.t154_guard_submerchant();
alter table public.finance_runtime_config
  drop constraint finance_runtime_marketplace_provider_check,
  drop constraint finance_runtime_config_merchant_model_check,
  drop column merchant_model;
commit;
```

- `finance_commission_policies` tablosunda karar satırı (`version=1`) bulunur. Tablo düşürülürse karar kaydı da gider; ancak karar bu raporda ve migration dosyasında da kayıtlıdır. Tablo dolu bir hak ediş geçmişine bağlıysa geri alma zaten reddedilir.
- Pazaryeri verisi oluştuktan sonra (A3 ve sonrası) şema geri alınmaz; **yalnızca bayrakla** kapatılır. Mevcut finans kayıtları hiçbir koşulda silinmez veya yeniden oluşturulmaz.
- TEST'e uygulanmışsa geri alma, T152'deki gibi koruma betiği üzerinden ve **ayrı onayla** yapılır.

---

## 6. Yerel testler ve kabul kriterleri

### 6.1 Çevrimdışı test: `tests/t154-a1-marketplace-foundation.test.mjs` (`npm test` içinde)

| # | Test | Kabul |
|---|---|---|
| T-O1 | Migration metni yalnızca izinli ifadeleri içeriyor | Mevcut nesneler üzerinde `drop`, `alter … drop`, `update`, `delete`, `truncate` yok. Mevcut tablo üzerinde **tek** `alter table` var (`finance_runtime_config add column`). |
| T-O2 | Her yeni tablo için RLS açma, `revoke … service_role` ve yalnızca `grant select` | 4 tablonun 4'ünde |
| T-O3 | Her `security definer` fonksiyonda `set search_path=''` | %100 |
| T-O4 | T151 koruması `evaluate(..., strict:true)` dry-run | `status='allowed'`; geri alma dosyası bulundu |
| T-O5 | Geri alma dosyası A1'deki her nesneyi tersine çeviriyor; doluysa reddediyor | Nesne listesi birebir |
| T-O6 | Ham kişisel veri sütunu yok | `iban`, `identity_number`, `tax_number`, `tckn` adlı tam sütun yok; yalnızca `*_last4` |
| T-O7 | `finance_marketplace_split` formülünün JS ikizi (**BigInt ile**) | 1…1.000.000 kuruşta `(t*7000n+5000n)/10000n` ifadesi PostgreSQL'in tam ondalıklı `round(t*0.70)` sonucuna eşit (referans: `(7t+5)/10`, tam sayı). Ayrıca `tech+platform===t`. **Not:** JS kayan noktalı `Math.round(t*0.7)` referans olarak **kullanılamaz**; ön kontrolde 1.000.000 değerden 18.724'ünde farklı sonuç verdi (ör. `5*0.7 = 3.4999…`). Uygulama kodunda (A2/A5) oran hesabı asla kayan noktayla yapılmamalı; yalnızca bu veritabanı fonksiyonu veya BigInt kullanılmalı. |

### 6.2 Tek kullanımlık PostgreSQL entegrasyonu: `supabase/tests/t154_a1_marketplace_foundation_integration.sql`

Koşullar:
- `stage12_finance_integration.sql` ile aynı desen: veritabanı adı korumalı (`tekniko_stage10_test`); bağlı Supabase projesinde çalışmayı reddeder.
- Önce mevcut migration zinciri, ardından A1 uygulanır.
- **[VARSAYIM]** Yerel zincirin hangi komutla kurulduğu A1 başında doğrulanacak. Mevcut `supabase/tests/*` dosyaları bu deseni kullanıyor.

| # | Test | Kabul |
|---|---|---|
| T-S1 | A1 öncesi ve sonrası `finance_*`, `t100_*`, `t103_*`, `t142_*`, `t143_*` tablolarının satır sayısı ve içerik özeti (md5) | Birebir aynı |
| T-S2 | `finance_runtime_config.merchant_model` | `'standard'`; `provider='fake'` iken `'marketplace'` yazılamıyor |
| T-S3 | `finance_marketplace_split` ile `t100_distribution_simulations` kısıt formülünün karşılaştırması | 1…100.000 kuruşta birebir eşit; toplam her zaman tam |
| T-S4 | Komisyon tablosu | `update` ve `delete` reddediliyor |
| T-S5 | Alt üye kısıtları | Platformda `user_id` dolu → ret; teknisyende `user_id` boş → ret; aktif olmayan teknisyen → ret; anahtar ve doğrulama olmadan `active` → ret; ortam başına ikinci aktif platform → ret; kimlik veya anahtar değişimi → ret; silme → ret |
| T-S6 | Ödeme kalemi | Platform olmayan ilk alt üye → ret; ilk pay ≠ 0 → ret; ortam uyuşmazlığı → ret; ödenen tutar ikinci kez değişiyor → ret; onaylı kalemin durumu geri gidiyor → ret; silme → ret |
| T-S7 | Hak ediş ataması | Hedef platform → ret; hedef başka usta → ret; `job_id` sonuçlandırmanın işi değil → ret; `tech+platform≠paid` → ret; tutar veya hedef güncelleme → ret; izinsiz durum geçişi (ör. `planned → approved`) → ret; aynı kalemde ikinci canlı atama → ret; `approved` sonrası değişiklik → ret |
| T-S8 | Yetki | `anon` ve `authenticated` için 4 tabloda `SELECT`, `INSERT`, `UPDATE`, `DELETE` reddediliyor; `service_role` yalnızca `SELECT`; fonksiyonları yalnızca `service_role` çalıştırıyor |
| T-S9 | Geri alma | Boşken tam geri dönüyor (katalog parmak izi A1 öncesiyle aynı); doluyken reddediliyor |

### 6.3 A1 kabul kriterleri (hepsi)
1. `npm test` tam yeşil. Mevcut finans testleri **düzenlenmeden** geçmeli; tek istisna allowlist #5.
2. T-O1…T-O7 ve T-S1…T-S9 geçmeli.
3. Gizli veri ve kişisel veri taraması 0 eşleşme.
4. T151 koruması katı (strict) kipte `allowed`.
5. TEST'e uygulama **A1 kapsamında değildir**. Ayrı onayla yapılırsa koruma betiği, yetki anlık görüntüsü ve manifest kaydı ile birlikte yapılır.

---

## 7. Açık kararlar (A1'i etkileyenler) ve öneriler

| # | Karar | Öneri ve gerekçe | A1'e etkisi |
|---|---|---|---|
| **K1** | Kuruş yuvarlama | Öneri: yarım yukarı, teknisyen lehine (`half_up_technician`). Mevcut T100 simülasyon kısıtı ve davranışıyla birebir aynı; regresyon yok, toplam her zaman tam. | **Engelleyici.** Komisyon satırına yazılır. Karar başka olursa yalnızca `rounding_rule` değeri ve formül değişir. |
| K2 | Kişisel veri saklama | Öneri: ham veri yok, yalnızca isteğe bağlı son 4 hane | Şema buna göre yazıldı. Karar "hiç tutma" olursa `*_last4` sütunları çıkarılır. |
| K3 | Usta tipi | Öneri: ilk sürümde `PERSONAL` | Şema üç tipi de kabul eder (iyzico listesi); kısıtlama A3'te uygulanır. A1'i engellemez. |
| K4 | Ek ücrete %70/%30 | Öneri: aynen uygulanır | A1'i etkilemez; A5'te uygulanır. |
| K5 | Onay zamanı | Öneri: T100 `verified` sonrası ilk cron turu | A1'i etkilemez. |
| K6 | Komisyon kararının `approved_by` alanı | Öneri: karar bir kullanıcı kaydına bağlanacaksa admin kullanıcı kimliği; değilse `null` + `decision_reference` | A1 taslağında `null` + referans. |

---

## 8. Sonraki aşamalarla bağımlılıklar

| Aşama | A1'den ihtiyacı | A1'e eklemediğimiz, o aşamada gelecek olan |
|---|---|---|
| **A2** Sağlayıcı | `merchant_model` | `finance_iyzico_operations` operasyon, referans ve tutar kısıtlarının genişletilmesi; `finance_iyzico_integration_status` çıktısına `merchantModel`; yerel HMAC uyum testi (ayrı onay) |
| **A3** Alt üye | `finance_submerchants` | Yazıcı ve okuyucu RPC'ler (kayıt, senkron, maskeli okuma); dağıtım kapısı; usta ve admin ekranları |
| **A4** PRE_AUTH sepeti | Aktif platform alt üyesi satırı, `merchant_model` | Başarılı PRE_AUTH'tan `finance_payment_items` kaydı (yazıcı RPC) |
| **A5** Atama, doğrulama, onay | `finance_payment_items`, `finance_payout_assignments`, `finance_marketplace_split` | Claim kapısı (T145 zinciri sarmalanır), kuyruk RPC'leri, defter hesapları (`technician_payable`, `technician_released`, `provider_fee`), mutabakat kodları |
| **A6** Senaryolar | Atama revizyonu ve `superseded` | İade engelleri, kısmi tahsilat formülü, "hak ediş hedefi düzeltme" admin işlemi |
| **A7** Uçtan uca | Hepsi | T146 pazaryeri kipi; Sandbox ile gerçek ödeme ayrımı raporda korunur |

---

## 9. Onay gerektiren sonraki adım

A1 geliştirmesine başlamak için gerekenler:
- **(1)** K1 yuvarlama kararı.
- **(2)** Açık geliştirme onayı.

Onay verilirse yalnızca §1'deki 5 dosyaya dokunulur ve testler yalnızca yerelde, tek kullanımlık PostgreSQL üzerinde çalıştırılır. TEST'e uygulama, commit ve push ayrıca onaylanır.
