export class AuthSession {
  constructor({ api, onChange = () => {}, onExpired = () => {}, schedule = setTimeout, cancelSchedule = clearTimeout } = {}) {
    this.api = api;
    this.onChange = onChange;
    this.onExpired = onExpired;
    // Los temporizadores de Window también pueden lanzar Illegal invocation al
    // recibir una referencia desacoplada mediante inyección de dependencias.
    this.schedule = (...args) => Reflect.apply(schedule, globalThis, args);
    this.cancelSchedule = (...args) => Reflect.apply(cancelSchedule, globalThis, args);
    this.tokens = null;
    this.profile = null;
    this.timer = null;
    this.refreshing = null;
    this.generation = 0;
  }

  getAccessToken() { return this.tokens?.access_token ?? null; }
  isAuthenticated() { return Boolean(this.tokens?.access_token); }

  setTokens(tokens) {
    if (!tokens?.access_token) throw new Error("Sesión incompleta");
    const issuedAt = Date.now();
    const rawExpiry = Number(tokens.expires_at ?? tokens.exp_at ?? tokens.exp);
    const expiresAt = Number.isFinite(rawExpiry)
      ? (rawExpiry < 1e12 ? rawExpiry * 1000 : rawExpiry)
      : Number(tokens.expires_in) > 0 ? issuedAt + Number(tokens.expires_in) * 1000 : null;
    this.tokens = { ...tokens, issuedAt, expiresAt };
    this.scheduleRefresh();
    this.onChange("tokens");
  }

  scheduleRefresh() {
    if (this.timer !== null) this.cancelSchedule(this.timer);
    this.timer = null;
    if (!this.tokens?.refresh_token || !Number.isFinite(this.tokens.expiresAt)) return;
    const delay = Math.max(1000, this.tokens.expiresAt - Date.now() - 30000);
    this.timer = this.schedule(() => this.refresh().catch((error) => {
      this.clear();
      this.onExpired(error);
    }), delay);
  }

  async login(email, password) {
    try {
      this.setTokens(await this.api.login(email, password));
      this.profile = await this.api.me();
      this.onChange("login");
      return this.profile;
    } catch (error) {
      this.clear();
      throw error;
    }
  }

  async refresh() {
    if (this.refreshing) return this.refreshing;
    const refreshToken = this.tokens?.refresh_token;
    if (!refreshToken) throw new Error("Refresh token ausente");
    const generation = this.generation;
    this.refreshing = this.api.refresh(refreshToken).then((tokens) => {
      if (generation !== this.generation) return null;
      this.setTokens(tokens);
      return tokens;
    }).finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  async logout() {
    const refreshToken = this.tokens?.refresh_token;
    try { if (refreshToken) await this.api.logout(refreshToken); } finally { this.clear(); }
  }

  clear() {
    if (this.timer !== null) this.cancelSchedule(this.timer);
    this.timer = null;
    this.generation += 1;
    this.tokens = null;
    this.profile = null;
    this.onChange("cleared");
  }
}
