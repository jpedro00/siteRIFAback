import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import {
  cleanup,
  createHarness,
  grantMembership,
  grantPlatformRole,
  hasTestDatabase,
  loginAs,
  seedAccount,
  seedTenantWithSlug,
  skipReason,
  unique,
  type Harness,
} from './helpers/apiHarness.js';

/** MFA_ENFORCEMENT=off: ninguem e barrado por falta do autenticador (decisao D-10). */
describe.skipIf(!hasTestDatabase)(`autenticador desligado por configuracao ${hasTestDatabase ? '' : skipReason}`, () => {
  let off: Harness;
  let on: Harness;

  beforeAll(async () => {
    off = await createHarness({ mfaEnforcement: 'off' });
    on = await createHarness();
  }, 120_000);

  afterAll(async () => {
    await cleanup(off.owner);
    await off?.close();
    await on?.close();
  });

  async function dono() {
    const slug = unique('mfaoff-');
    const tenantId = await seedTenantWithSlug(off.owner, slug);
    const account = await seedAccount(off.owner);
    await grantMembership(off.owner, { tenantId, userId: account.userId, role: 'OWNER' });
    return { account, slug };
  }

  it('dono sem fator entra direto e acessa o painel da comunidade', async () => {
    const { account, slug } = await dono();
    const { status, cookie } = await loginAs(off, account);
    expect(status).toBe('authenticated');

    const res = await request(off.app).get('/api/tenant/context').set('Cookie', cookie).set('x-tenant-slug', slug);
    expect(res.status).toBe(200);
  });

  it('administrador da plataforma sem fator acessa rota privilegiada', async () => {
    const account = await seedAccount(off.owner);
    await grantPlatformRole(off.owner, { userId: account.userId, role: 'PLATFORM_OPERATIONS' });
    const { status, cookie } = await loginAs(off, account);
    expect(status).toBe('authenticated');

    const res = await request(off.app).get('/api/platform/creators').set('Cookie', cookie);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
  });

  it('o padrao continua exigindo: a mesma conta, com a exigencia ligada, e barrada', async () => {
    const slug = unique('mfaon-');
    const tenantId = await seedTenantWithSlug(on.owner, slug);
    const account = await seedAccount(on.owner);
    await grantMembership(on.owner, { tenantId, userId: account.userId, role: 'OWNER' });
    const { status, cookie } = await loginAs(on, account);
    expect(status).toBe('mfa_enrollment_required');
    const res = await request(on.app).get('/api/tenant/context').set('Cookie', cookie).set('x-tenant-slug', slug);
    expect(res.status).toBe(403);
  });
});
