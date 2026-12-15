# Aplica as migrations pendentes (0033 e 0034) no banco informado, depois de um backup.
# A URL e pedida aqui, no seu terminal, e fica so na memoria deste processo.
# Uso (na pasta siteRIFAback):  powershell -ExecutionPolicy Bypass -File scripts\aplicar-migrations.ps1

$ErrorActionPreference = 'Stop'

$segura = Read-Host 'Cole a URL de migracao do banco (nao aparece na tela)' -AsSecureString
$url = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto(
  [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura))
if (-not $url.StartsWith('postgres')) { throw 'A URL precisa comecar com postgres:// ou postgresql://' }

$pasta = Join-Path $PWD ("backups\" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
New-Item -ItemType Directory -Force $pasta | Out-Null

Write-Host "1/3 Backup em $pasta"
$env:BACKUP_DATABASE_URL = $url
node scripts/db-backup.mjs backup $pasta
if ($LASTEXITCODE -ne 0) { throw 'Backup falhou: nada foi alterado no banco.' }

Write-Host '2/3 Aplicando migrations pendentes'
$env:MIGRATION_DATABASE_URL = $url
npm run db:migrate
if ($LASTEXITCODE -ne 0) { throw 'Migracao falhou. O backup esta em ' + $pasta }

Write-Host '3/3 Conferindo (deve dizer: nenhuma migration pendente)'
npm run db:migrate

Remove-Item Env:BACKUP_DATABASE_URL, Env:MIGRATION_DATABASE_URL
Write-Host 'Pronto. Agora troque a senha do banco no Supabase e nas variaveis do Render.'
