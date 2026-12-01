"use strict";

const sharedBackend = (() => {
  const endpoint = "https://wfczrmdlodtdatffrkne.supabase.co";
  const publishableKey = "sb_publishable_AXvmQettfo3wKe4jF0U7ng_kmSANIl9";
  const sessionKey = "ivi-supabase-demo-session-v1";
  let session;
  let refreshPromise;

  try { session = JSON.parse(sessionStorage.getItem(sessionKey)); }
  catch { session = null; }

  function remember(next) {
    session = next;
    if (next) sessionStorage.setItem(sessionKey, JSON.stringify(next));
    else sessionStorage.removeItem(sessionKey);
  }

  async function request(path, { token, method = "GET", data } = {}) {
    const headers = { apikey: publishableKey };
    if (token) headers.Authorization = "Bearer " + token;
    if (data !== undefined) headers["Content-Type"] = "application/json";
    const response = await fetch(endpoint + path, { method, headers,
      body: data === undefined ? undefined : JSON.stringify(data), cache: "no-store",
    });
    const payload = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(payload?.message ?? payload?.msg ?? payload?.error_description ?? "服务暂不可用。");
      error.status = response.status;
      error.code = payload?.code;
      throw error;
    }
    return payload;
  }

  function applySession(payload) {
    remember({
      access_token: payload.access_token,
      refresh_token: payload.refresh_token,
      expiry: payload.expires_at ?? Math.floor(Date.now() / 1000) + payload.expires_in,
      user: { id: payload.user.id, email: payload.user.email },
    });
    return session;
  }

  async function signIn(email, password) {
    const response = await request("/auth/v1/token?grant_type=password", {
      method: "POST", data: { email, password },
    });
    return applySession(response).user;
  }

  async function token() {
    if (!session) throw new Error("请先登录。");
    if (session.expiry > Date.now() / 1000 + 30) return session.access_token;
    if (!refreshPromise) {
      const refreshing = session;
      refreshPromise = request("/auth/v1/token?grant_type=refresh_token", {
        method: "POST", data: { refresh_token: refreshing.refresh_token },
      }).then((data) => {
        if (session !== refreshing) throw new Error("会话已结束，请重新登录。");
        return applySession(data).access_token;
      }).catch((error) => {
        if (session === refreshing && (error.status === 400 || error.status === 401)) remember(null);
        throw error;
      }).finally(() => { refreshPromise = undefined; });
    }
    return refreshPromise;
  }

  async function signOut() {
    const current = session;
    remember(null);
    if (current) await request("/auth/v1/logout?scope=local", { method: "POST", token: current.access_token });
  }

  async function load() {
    const access = await token();
    const members = await request("/rest/v1/ivi_demo_members?select=role&limit=1", { token: access });
    if (!members.length) throw new Error("此账号还没有工作区权限，请联系维护者。");
    const rows = await request("/rest/v1/ivi_demo_workspace?select=revision,document&id=eq.1", { token: access });
    if (!rows.length) throw new Error("没有找到共享工作区，请检查初始化 SQL。");
    return { ...rows[0], role: members[0].role, user: session.user };
  }

  async function save(expectedRevision, document, summary) {
    const { log, ...editable } = document;
    const result = await request("/rest/v1/rpc/ivi_demo_save_workspace", {
      token: await token(), method: "POST", data: {
        expected_revision: expectedRevision, next_document: editable, action_summary: summary,
      },
    });
    return result[0];
  }

  return { signIn, signOut, load, save, user: () => session?.user };
})();
