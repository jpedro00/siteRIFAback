# Backup e restauração

Hoje o banco de staging (Supabase `RIFAS`) **não tem backup** por decisão registrada. Antes de
qualquer venda real isso precisa mudar: ligar o backup automático do provedor **e** manter cópias
próprias com o script abaixo.

## Cópia manual

Precisa do cliente do PostgreSQL 17 (`pg_dump`, `pg_restore`) no PATH e do papel **dono** do banco.

```powershell
$env:BACKUP_DATABASE_URL = '<url do papel dono>'
node scripts/db-backup.mjs backup C:\backups\clubedarifa
```

Guarde o arquivo fora da máquina e fora do provedor do banco. Ele contém dados pessoais:
proteja o acesso e defina por quanto tempo guardar (LGPD).

## Prova de restauração

Backup que nunca foi restaurado não é backup. Em um PostgreSQL **local e descartável**:

```powershell
$env:RESTORE_ADMIN_URL = 'postgres://postgres@127.0.0.1:5432/postgres'
node scripts/db-backup.mjs verify C:\backups\clubedarifa\clubedarifa-AAAAMMDD-HHMMSS.dump
```

O script cria um banco temporário, restaura, compara a contagem de linhas de todas as tabelas
com a origem e apaga o banco. Recusa servidor que não seja local, salvo `RESTORE_ALLOW_REMOTE=yes`.

Testado em 2026-12-15 contra o banco local de testes: 46 tabelas, contagens iguais. Não foi
testado contra o Supabase.

## Antes de aplicar migrations em staging ou produção

Faça a cópia e a prova de restauração. A restauração real (substituir o banco) não está
automatizada de propósito: é decisão de quem responde pelo incidente.

## Pendências

- Agendar a cópia (rotina diária) e definir retenção.
- Ligar o backup do provedor (plano pago, com recuperação em ponto no tempo) e testar.
