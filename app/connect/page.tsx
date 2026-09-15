"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { ConnStatus } from "@/lib/types";

type Id = "rakuten" | "gemini" | "openai" | "buffer" | "x" | "threads";
type FormId = "rakuten" | "gemini" | "openai" | "buffer";

const SERVICES: Array<{ id: Id; name: string; desc: string; mode: "oauth" | "form" }> = [
  { id: "rakuten", name: "楽天", desc: "アフィリエイトリンクの生成に使用", mode: "form" },
  { id: "gemini", name: "Gemini", desc: "投稿文の生成と品質チェック（無料枠あり・推奨）", mode: "form" },
  { id: "openai", name: "ChatGPT", desc: "投稿文の生成（有料・Geminiが未設定の場合に使用）", mode: "form" },
  {
    id: "buffer",
    name: "Buffer",
    desc: "X / Threads へまとめて投稿（Xの有料プラン不要）",
    mode: "form",
  },
  { id: "x", name: "X", desc: "@rakuten_uma_lab として直接投稿（Basicプラン必須）", mode: "oauth" },
  { id: "threads", name: "Threads", desc: "@rakuten_uma_lab として直接投稿", mode: "oauth" },
];

const FIELDS: Record<FormId, Array<{ key: string; label: string; ph: string }>> = {
  rakuten: [
    { key: "affiliateId", label: "AFFILIATE ID", ph: "57836f24.8adfc53e.… （リンク生成に使用）" },
    { key: "applicationId", label: "APPLICATION ID（任意）", ph: "ランキング自動取得を使う場合のみ" },
  ],
  gemini: [{ key: "apiKey", label: "API KEY", ph: "aistudio.google.com/apikey で取得（無料）" }],
  openai: [{ key: "apiKey", label: "API KEY", ph: "sk-..." }],
  buffer: [{ key: "apiKey", label: "API KEY", ph: "Buffer の Settings → API で発行" }],
};

export default function ConnectPage() {
  return (
    <Suspense fallback={<p className="conn-intro">読み込み中…</p>}>
      <ConnectInner />
    </Suspense>
  );
}

function ConnectInner() {
  const params = useSearchParams();
  const [status, setStatus] = useState<ConnStatus | null>(null);
  const [openForm, setOpenForm] = useState<Id | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<Id | null>(null);
  const [err, setErr] = useState<{ id: Id | "global"; msg: string } | null>(null);

  const load = useCallback(async () => {
    const r = await fetch("/api/connections", { cache: "no-store" });
    if (r.ok) setStatus(await r.json());
  }, []);

  useEffect(() => {
    void load();
    const e = params.get("error");
    if (e) setErr({ id: "global", msg: e });
  }, [load, params]);

  function start(s: (typeof SERVICES)[number]) {
    setErr(null);
    if (s.mode === "oauth") {
      // X / Threads は公式の認可画面へ遷移する
      window.location.href = `/api/oauth/${s.id}/start`;
      return;
    }
    setValues({});
    setOpenForm(openForm === s.id ? null : s.id);
  }

  /** 楽天/OpenAI: 入力値を送信 → サーバー側で疎通確認 → 成功なら即 ONLINE */
  async function submitForm(id: FormId) {
    setBusy(id);
    setErr(null);
    try {
      // 触っていない項目はキーが無いままになるので、
      // そのフォームの全項目を空文字で埋めてから送る
      const payload: Record<string, string> = {};
      for (const f of FIELDS[id]) payload[f.key] = (values[f.key] ?? "").trim();

      const res = await fetch(`/api/connections/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `接続に失敗しました (${res.status})`);
      setOpenForm(null);
      setValues({});
      await load();
    } catch (e) {
      setErr({ id, msg: `${(e as Error).message} [画面側]` });
    } finally {
      setBusy(null);
    }
  }

  async function disconnect(id: Id) {
    setBusy(id);
    try {
      await fetch(`/api/connections/${id}`, { method: "DELETE" });
      await load();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="connect-page">
      <div className="stage-head" style={{ padding: "0 0 14px" }}>
        <div className="brand">
          <div className="brand-mark">
            <span>A²</span>
          </div>
          <div>
            <h1>A²</h1>
            <div className="sub mono">AUTO AFFILIATE</div>
          </div>
        </div>
        <a className="head-link mono" href="/">
          ← BACK
        </a>
      </div>

      <p className="conn-intro">
        Gemini と Buffer の2つがあれば動きます。キーは暗号化して保存され、二度と表示されません。
      </p>

      {err?.id === "global" && <div className="conn-err">! {err.msg}</div>}

      <div>
        {SERVICES.map((s) => {
          const on = status ? status[s.id] : false;
          const user = s.id === "x" ? status?.xUsername : s.id === "threads" ? status?.threadsUsername : null;
          return (
            <div className="frame conn-row" key={s.id}>
              <div>
                <div className="conn-name">{s.name}</div>
                <div className="conn-desc">{on && user ? `@${user} として接続中` : s.desc}</div>
              </div>
              <div className="conn-status">
                <span className={`conn-text${on ? " on" : ""}`}>
                  <span className={`led${on ? " on" : ""}`} />
                  {on ? "ONLINE" : "OFFLINE"}
                </span>
                <button
                  className={`btn ${on ? "btn-ghost" : "btn-primary"} btn-sm`}
                  disabled={busy === s.id}
                  onClick={() => (on ? disconnect(s.id) : start(s))}
                >
                  {busy === s.id ? "接続中…" : on ? "解除" : "連携する"}
                </button>
              </div>

              {openForm === s.id && s.mode === "form" && (
                <div className="conn-form">
                  {FIELDS[s.id as FormId].map((f) => (
                    <div key={f.key}>
                      <label htmlFor={f.key}>{f.label}</label>
                      <input
                        id={f.key}
                        type="text"
                        autoComplete="off"
                        placeholder={f.ph}
                        value={values[f.key] ?? ""}
                        onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
                      />
                    </div>
                  ))}
                  <div className="conn-form-actions">
                    <button
                      className="btn btn-primary btn-sm"
                      disabled={busy === s.id}
                      onClick={() => submitForm(s.id as FormId)}
                    >
                      ▶ 接続を確認して保存
                    </button>
                    <button className="btn btn-text" onClick={() => setOpenForm(null)}>
                      キャンセル
                    </button>
                  </div>
                </div>
              )}

              {err?.id === s.id && <div className="conn-err">! {err.msg}</div>}
            </div>
          );
        })}
      </div>

      <footer>
        ※キーはサーバー側で暗号化保存され、再入力は不要です。Buffer 経由なら X の有料プランは不要です。
      </footer>
    </div>
  );
}
