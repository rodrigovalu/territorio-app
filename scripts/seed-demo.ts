/**
 * Gera o SQL dos corredores de demonstração (20 maiores cidades do Brasil, 1 corrida curta cada).
 * Uso: npx tsx scripts/seed-demo.ts > supabase/seed/demo-runners.sql (rodar como administrador no Supabase)
 * Remover depois: select public.remove_demo_runners();
 */
import { randomUUID } from 'node:crypto';

import { validateRun, type GpsPoint } from '../supabase/functions/_shared/validateRun.ts';

const RUNNERS: { name: string; city: string; lat: number; lng: number }[] = [
  { name: 'Lucas Andrade', city: 'São Paulo (Ibirapuera)', lat: -23.5874, lng: -46.6576 },
  { name: 'Mariana Costa', city: 'Rio de Janeiro (Aterro do Flamengo)', lat: -22.9365, lng: -43.1745 },
  { name: 'Pedro Henrique', city: 'Brasília (Parque da Cidade)', lat: -15.8015, lng: -47.9045 },
  { name: 'Ana Beatriz', city: 'Salvador (Dique do Tororó)', lat: -12.9835, lng: -38.5065 },
  { name: 'Rafael Moura', city: 'Fortaleza (Parque do Cocó)', lat: -3.7480, lng: -38.4870 },
  { name: 'Juliana Ramos', city: 'Belo Horizonte (Pampulha)', lat: -19.8530, lng: -43.9720 },
  { name: 'Thiago Lima', city: 'Manaus (Ponta Negra)', lat: -3.0700, lng: -60.0880 },
  { name: 'Camila Rocha', city: 'Curitiba (Parque Barigui)', lat: -25.4225, lng: -49.3085 },
  { name: 'Gabriel Nunes', city: 'Recife (Parque da Jaqueira)', lat: -8.0375, lng: -34.9040 },
  { name: 'Larissa Melo', city: 'Goiânia (Parque Flamboyant)', lat: -16.7130, lng: -49.2330 },
  { name: 'Bruno Carvalho', city: 'Belém (Parque Ecológico)', lat: -1.4300, lng: -48.4600 },
  { name: 'Fernanda Dias', city: 'Porto Alegre (Parque Redenção)', lat: -30.0375, lng: -51.2150 },
  { name: 'Mateus Pereira', city: 'Guarulhos (Bosque Maia)', lat: -23.4505, lng: -46.5320 },
  { name: 'Beatriz Santos', city: 'Campinas (Lagoa do Taquaral)', lat: -22.8740, lng: -47.0550 },
  { name: 'Diego Ferreira', city: 'São Luís (Parque do Bom Menino)', lat: -2.5420, lng: -44.2950 },
  { name: 'Letícia Alves', city: 'São Gonçalo (Centro)', lat: -22.8270, lng: -43.0540 },
  { name: 'Felipe Barbosa', city: 'Maceió (Parque Municipal)', lat: -9.6280, lng: -35.7240 },
  { name: 'Isabela Ribeiro', city: 'Teresina (Parque Potycabana)', lat: -5.0705, lng: -42.7885 },
  { name: 'Rodrigo Teixeira', city: 'Campo Grande (Parque das Nações Indígenas)', lat: -20.4525, lng: -54.5725 },
  { name: 'Natália Gomes', city: 'João Pessoa (Parque Solon de Lucena)', lat: -7.1195, lng: -34.8790 },
];

// gerador determinístico (sempre os mesmos dados)
let seed = 20261201;
const rnd = () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
};

const now = Date.now();
const DAY_START = now - 20 * 3600 * 1000; // corridas espalhadas nas últimas 20 h
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

const out: string[] = ['begin;'];
RUNNERS.forEach((r, i) => {
  const id = randomUUID();
  const email = `demo${String(i + 1).padStart(2, '0')}@pacehunter.invalid`;
  const km = 3 + rnd() * 4.5; // 3 a 7,5 km
  const speed = 1000 / (300 + rnd() * 90); // pace 5:00 a 6:30 /km
  const dt = 5; // um ponto a cada 5 s
  const n = Math.round((km * 1000) / speed / dt);
  const R = (km * 1000) / (2 * Math.PI); // volta fechada
  const start = DAY_START + Math.floor(rnd() * 16 * 3600 * 1000);
  const phase = rnd() * Math.PI * 2;
  const squash = 0.6 + rnd() * 0.4;
  const pts: GpsPoint[] = [];
  for (let k = 0; k <= n; k++) {
    const a = phase + (k / n) * Math.PI * 2;
    const wob = 1 + 0.06 * Math.sin(a * 5 + i);
    const dx = (Math.cos(a) - Math.cos(phase)) * R * wob;
    const dy = (Math.sin(a) - Math.sin(phase)) * R * wob * squash;
    pts.push({
      t: start + k * dt * 1000,
      lat: r.lat + dy / 111_320 + (rnd() - 0.5) * 0.00002,
      lng: r.lng + dx / (111_320 * Math.cos((r.lat * Math.PI) / 180)) + (rnd() - 0.5) * 0.00002,
      acc: 5,
      alt: null,
    });
  }
  const v = validateRun(pts, now);
  if (!v.ok) throw new Error(`${r.name}: ${v.reason}`);
  // trajeto guardado com 1 ponto a cada 30 s (só para exibição); o cálculo usou todos os pontos
  const route = pts.filter((_, k) => k % 6 === 0 || k === pts.length - 1).map((p) => [+p.lat.toFixed(5), +p.lng.toFixed(5), p.t, null]);

  out.push(`-- ${r.name} · ${r.city} · ${v.distanceKm} km`);
  out.push(
    `insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, banned_until)
     values ('${id}', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', ${q(email)},
             '{"provider":"demo","providers":["demo"]}', ${q(JSON.stringify({ full_name: r.name, demo_city: r.city }))},
             now(), now(), '2999-01-01');`,
  );
  out.push(`update public.profiles set is_demo = true, terms_version = 'demo', terms_accepted_at = now() where id = '${id}';`);
  out.push(
    `select public.apply_run('${id}', '${randomUUID()}', to_timestamp(${v.startedAt / 1000}), to_timestamp(${v.endedAt / 1000}),
       ${v.distanceKm}, ${v.movingSeconds}, ${q(JSON.stringify(route))}::jsonb, ${q(JSON.stringify(v.flags))}::jsonb,
       ${q(JSON.stringify(v.cells))}::jsonb,
       ${q(JSON.stringify({ avgPaceS: v.avgPaceS, elevationGainM: 0, splits: v.splits }))}::jsonb);`,
  );
});
out.push(`delete from public.user_visits v using public.profiles p where p.id = v.user_id and p.is_demo;`);
out.push('commit;');
console.log(out.join('\n'));
