import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { hashPassword } from '../src/services/authService';
import { createUser } from './helpers';

/** Sign-in for the Android app: tokens in the body, Bearer auth, no cookies. */
const app = createApp();
const APP_ORIGIN = 'https://app.subplug.local';
const PASSWORD = 'Correct-Horse-9-Battery';

async function appUser() {
  const user = await createUser({ passwordHash: await hashPassword(PASSWORD) });
  return user;
}

function fromApp(req: request.Test) {
  return req.set('Origin', APP_ORIGIN).set('X-SubPlug-Client', 'android');
}

describe('mobile app authentication', () => {
  it('returns tokens in the body (not cookies) and accepts them as a Bearer header', async () => {
    const user = await appUser();
    const login = await fromApp(request(app).post('/api/v1/auth/login')).send({ email: user.email, password: PASSWORD });

    expect(login.status, JSON.stringify(login.body)).toBe(200);
    expect(login.body.data.tokens.accessToken).toBeTruthy();
    expect(login.body.data.tokens.refreshToken).toBeTruthy();
    expect(login.headers['set-cookie']).toBeUndefined();
    expect(login.headers['access-control-allow-origin']).toBe(APP_ORIGIN);

    const me = await fromApp(request(app).get('/api/v1/auth/me')).set(
      'Authorization',
      `Bearer ${login.body.data.tokens.accessToken}`
    );
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe(user.email);
  });

  it('rotates the refresh token from the body, and logout revokes it', async () => {
    const user = await appUser();
    const login = await fromApp(request(app).post('/api/v1/auth/login')).send({ email: user.email, password: PASSWORD });
    const { accessToken, refreshToken } = login.body.data.tokens;

    const refreshed = await fromApp(request(app).post('/api/v1/auth/refresh')).send({ refreshToken });
    expect(refreshed.status, JSON.stringify(refreshed.body)).toBe(200);
    const next = refreshed.body.data.tokens;
    expect(next.refreshToken).not.toBe(refreshToken);

    // The old refresh token is single-use.
    const reused = await fromApp(request(app).post('/api/v1/auth/refresh')).send({ refreshToken });
    expect(reused.status).toBe(401);

    const logout = await fromApp(request(app).post('/api/v1/auth/logout'))
      .set('Authorization', `Bearer ${next.accessToken ?? accessToken}`)
      .send({ refreshToken: next.refreshToken });
    expect(logout.status).toBe(200);
    const afterLogout = await fromApp(request(app).post('/api/v1/auth/refresh')).send({ refreshToken: next.refreshToken });
    expect(afterLogout.status).toBe(401);
  });

  it('leaves the website unchanged: cookies, no tokens in the body, CSRF still enforced', async () => {
    const user = await appUser();
    const noCsrf = await request(app).post('/api/v1/auth/login').send({ email: user.email, password: PASSWORD });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_VALIDATION_FAILED');

    const web = await request(app)
      .post('/api/v1/auth/login')
      .set('Cookie', 'qt_csrf=web-token')
      .set('X-CSRF-Token', 'web-token')
      .send({ email: user.email, password: PASSWORD });
    expect(web.status, JSON.stringify(web.body)).toBe(200);
    expect(web.body.data.tokens).toBeUndefined();
    expect(String(web.headers['set-cookie'])).toContain('HttpOnly');
  });

  it('only allows the app origin and known sites through CORS', async () => {
    const allowed = await request(app)
      .options('/api/v1/auth/login')
      .set('Origin', APP_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type,x-subplug-client,authorization');
    expect(allowed.status).toBe(204);
    expect(String(allowed.headers['access-control-allow-headers']).toLowerCase()).toContain('x-subplug-client');

    const denied = await request(app)
      .options('/api/v1/auth/login')
      .set('Origin', 'https://evil.example.com')
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'x-subplug-client');
    expect(denied.status).toBe(403);
  });
});
