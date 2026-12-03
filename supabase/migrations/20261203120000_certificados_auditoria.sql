-- Correções da auditoria de certificados (03/12/2026).
--
-- 1. certificate_data: o CPF só sai quando aparece em um texto DENTRO da folha
--    (blocos fora da área não contam), aceita {{ cpf }} com espaços e vai sempre
--    mascarado (***.456.789-**) — a página pública é aberta por qualquer pessoa com o link/QR.
--    O mesmo critério vale para e-mail e telefone.
-- 2. register_training: nomes sem espaços duplicados.
-- 3. Ajuste dos nomes já cadastrados com espaços sobrando.

create or replace function public.certificate_data(p_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r public.training_registrations;
  pg public.pages;
  st public.site_settings;
  tpl jsonb;
  txt text;
begin
  select * into r from public.training_registrations where certificate_code = upper(trim(p_code)) and attended;
  if not found then
    return null;
  end if;
  select * into pg from public.pages where id = r.page_id;
  select * into st from public.site_settings where id = 1;
  tpl := coalesce(pg.certificate_template, st.certificate_template);
  -- Só os textos que começam dentro da folha (mesma regra de isOnPage no editor).
  select coalesce(string_agg(b->>'text', ' '), '') into txt
    from jsonb_array_elements(coalesce(tpl->'blocks', '[]'::jsonb)) b
   where coalesce((b->>'x')::numeric, 0) >= -5 and coalesce((b->>'x')::numeric, 0) < 95
     and coalesce((b->>'y')::numeric, 0) >= 0 and coalesce((b->>'y')::numeric, 0) < 95;
  return jsonb_build_object(
    'template', tpl,
    'festival', st.festival_name,
    'theme', st.theme,
    'name', r.name,
    'cpf', case
      when r.cpf is not null and (tpl is null or txt ~* '\{\{\s*cpf\s*\}\}')
      then '***.' || substr(r.cpf, 4, 3) || '.' || substr(r.cpf, 7, 3) || '-**'
    end,
    'email', case when txt ~* '\{\{\s*email\s*\}\}' then r.email end,
    'phone', case when txt ~* '\{\{\s*telefone\s*\}\}' then r.phone end,
    'code', r.certificate_code,
    'title', pg.title,
    'kind', pg.kind,
    'starts_at', pg.starts_at,
    'ends_at', pg.ends_at,
    'location', pg.location,
    'hours', pg.certificate_hours
  );
end $$;

create or replace function public.register_training(p_page uuid, p_name text, p_email text, p_phone text, p_cpf text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  pg public.pages;
  total integer;
  new_id uuid;
  doc text := nullif(regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g'), '');
begin
  select * into pg from public.pages where id = p_page for update;
  if not found or pg.kind not in ('evento', 'cortejo', 'capacitacao')
     or not (pg.status = 'published' or (pg.status = 'scheduled' and pg.publish_at <= now())) then
    raise exception 'Página não encontrada.' using errcode = 'P0002';
  end if;
  if not pg.registration_enabled then
    raise exception 'As inscrições não estão abertas.' using errcode = 'P0001';
  end if;
  if doc is not null and doc !~ '^[0-9]{11}$' then
    raise exception 'CPF inválido.' using errcode = 'P0001';
  end if;
  if pg.capacity is not null then
    select count(*) into total from public.training_registrations where page_id = pg.id;
    if total >= pg.capacity then
      raise exception 'As vagas esgotaram.' using errcode = 'P0001';
    end if;
  end if;
  insert into public.training_registrations (page_id, name, email, phone, cpf)
  values (pg.id, regexp_replace(trim(p_name), '\s+', ' ', 'g'), lower(trim(p_email)), nullif(trim(coalesce(p_phone, '')), ''), doc)
  returning id into new_id;
  return new_id;
exception when unique_violation then
  raise exception 'Este e-mail já está inscrito.' using errcode = 'P0001';
end $$;

update public.training_registrations
   set name = regexp_replace(trim(name), '\s+', ' ', 'g')
 where name <> regexp_replace(trim(name), '\s+', ' ', 'g');
