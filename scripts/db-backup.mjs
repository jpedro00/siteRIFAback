/**
 * Backup e prova de restauracao do PostgreSQL.
 *
 *   node scripts/db-backup.mjs backup <pasta>
 *       Gera <pasta>/clubedarifa-AAAAMMDD-HHMMSS.dump (pg_dump -Fc) do banco em
 *       BACKUP_DATABASE_URL (use o papel dono, nunca o da API).
 *
 *   node scripts/db-backup.mjs verify <arquivo.dump>
 *       Restaura em um banco DESCARTAVEL (RESTORE_ADMIN_URL aponta para um servidor
 *       local ou de teste, nunca para producao), compara a contagem de linhas de
 *       todas as tabelas com a do banco de origem e apaga o banco criado.
 *
 * A senha vai por PGPASSWORD, nunca na linha de comando nem na saida.
 * Backup que nunca foi restaurado nao e backup: rode `verify` depois de cada `backup`
 * e periodicamente sobre o arquivo mais recente.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import pg from 'pg';

const [modo, alvo] = process.argv.slice(2);

function pgEnv(url) {
  const u = new URL(url);
  return {
    args: ['-h', u.hostname, '-p', u.port || '5432', '-U', decodeURIComponent(u.username)],
    env: {
      ...process.env,
      PGPASSWORD: decodeURIComponent(u.password),
      ...(u.searchParams.get('sslmode') ? { PGSSLMODE: u.searchParams.get('sslmode') } : {}),
    },
    database: u.pathname.slice(1),
  };
}

function rodar(programa, args, env) {
  const r = spawnSync(programa, args, { env, stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.error) throw new Error(`${programa} nao encontrado no PATH (instale o cliente do PostgreSQL 17).`);
  if (r.status !== 0) throw new Error(`${programa} terminou com codigo ${r.status}.`);
}

async function contagens(url) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(
      `SELECT schemaname, relname FROM pg_stat_user_tables
        WHERE schemaname IN ('public','app') ORDER BY 1, 2`,
    );
    const out = {};
    for (const { schemaname, relname } of rows) {
      const q = `"${schemaname}"."${relname}"`;
      out[`${schemaname}.${relname}`] = Number((await client.query(`SELECT count(*) AS n FROM ${q}`)).rows[0].n);
    }
    return out;
  } finally {
    await client.end();
  }
}

if (modo === 'backup' && alvo) {
  const url = process.env.BACKUP_DATABASE_URL;
  if (!url) throw new Error('Defina BACKUP_DATABASE_URL.');
  const pasta = resolve(alvo);
  mkdirSync(pasta, { recursive: true });
  const t = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const arquivo = join(pasta, `clubedarifa-${t}.dump`);
  const { args, env, database } = pgEnv(url);
  rodar('pg_dump', [...args, '-d', database, '-Fc', '--no-owner', '-f', arquivo], env);
  console.log(`Backup gravado: ${arquivo} (${statSync(arquivo).size} bytes)`);
  console.log('Proximo passo: node scripts/db-backup.mjs verify <arquivo>');
} else if (modo === 'verify' && alvo) {
  const origem = process.env.BACKUP_DATABASE_URL;
  const admin = process.env.RESTORE_ADMIN_URL;
  if (!origem || !admin) throw new Error('Defina BACKUP_DATABASE_URL e RESTORE_ADMIN_URL.');
  if (!/127\.0\.0\.1|localhost/.test(admin) && process.env.RESTORE_ALLOW_REMOTE !== 'yes') {
    throw new Error('RESTORE_ADMIN_URL nao e local. Restaure so em servidor descartavel (RESTORE_ALLOW_REMOTE=yes confirma).');
  }
  const arquivo = resolve(alvo);
  const nome = `restore_check_${Date.now()}`;
  const a = pgEnv(admin);
  const adminClient = new pg.Client({ connectionString: admin });
  await adminClient.connect();
  await adminClient.query(`CREATE DATABASE ${nome}`);
  const destino = new URL(admin);
  destino.pathname = `/${nome}`;
  let falhou = null;
  try {
    // Restore pode avisar de extensoes/papeis ausentes; o que decide e a contagem de linhas.
    rodar('pg_restore', [...a.args, '-d', nome, '--no-owner', '--exit-on-error', arquivo], a.env);
    const [antes, depois] = [await contagens(origem), await contagens(destino.toString())];
    const diferencas = Object.keys(antes).filter((k) => antes[k] !== depois[k]);
    const faltando = Object.keys(antes).filter((k) => !(k in depois));
    console.log(`Tabelas conferidas: ${Object.keys(antes).length}`);
    if (diferencas.length || faltando.length) {
      falhou = `Divergencia em: ${[...new Set([...diferencas, ...faltando])].join(', ')}`;
    }
  } catch (e) {
    falhou = e.message;
  } finally {
    await adminClient.query(`DROP DATABASE IF EXISTS ${nome}`);
    await adminClient.end();
  }
  if (falhou) {
    console.error(`RESTAURACAO NAO CONFERIU: ${falhou}`);
    process.exit(1);
  }
  console.log('Restauracao conferida: contagem de linhas igual em todas as tabelas.');
} else {
  console.error('Uso: backup <pasta> | verify <arquivo.dump>');
  process.exit(2);
}
