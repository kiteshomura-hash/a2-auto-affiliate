"use client";

import { useCallback, useEffect, useState } from "react";
import { Dial } from "@/components/Dial";
import { ConfirmModal } from "@/components/ConfirmModal";
import { pickFromHtml } from "@/lib/browserFetch";
import type { Item, HistoryEntry } from "@/lib/types";

// 楽天アフィリエイトのリンク（短縮・通常）と素の商品URLを拾う
const RAKUTEN_LINK =
  /https?:\/\/(?:(?:a\.)?r10\.to|hb\.afl\.rakuten\.co\.jp|affiliate\.rakuten\.co\.jp|item\.rakuten\.co\.jp)\/[^\s]+/g;
const RANKING_URL = "https://ranking.rakuten.co.jp/daily/100227/";

type Stage = 1 | 2 | 3 | 4;

export default function App() {
  const [stage, setStage] = useState<Stage>(1);
  const [urlText, setUrlText] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [genDone, setGenDone] = useState(0);
  const [postDone, setPostDone] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [modal, setModal] = useState<{ text: string; run: () => void } | null>(null);
  const [sheet, setSheet] = useState<"input" | "review" | "history" | null>(null);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [plat, setPlat] = useState<"x" | "threads">("x");

  const urls = (urlText.match(RAKUTEN_LINK) ?? []).slice(0, 10);

  const loadHistory = useCallback(async () => {
    const r = await fetch("/api/history", { cache: "no-store" });
    if (r.ok) setHistory((await r.json()).entries ?? []);
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  /* ---------- 生成 ---------- */
  async function generate() {
    if (urls.length === 0) return;
    setBusy(true);
    setError(null);
    setItems([]);
    setGenDone(0);
    setPostDone(0);

    const acc: Item[] = [];
    const errs: string[] = [];
    for (let i = 0; i < urls.length; i++) {
      // Gemini の無料枠は1分15回。連続実行で上限に当たらないよう間隔を置く
      if (i > 0) await new Promise((r) => setTimeout(r, 4500));

      // 一時的な失敗（混雑・レート制限）は1回だけ作り直す
      let lastError = "";
      let done = false;
      for (let retry = 0; retry < 2 && !done; retry++) {
        if (retry > 0) await new Promise((r) => setTimeout(r, 8000));
        try {
          // 1) リンクを解決して商品ページのHTMLを取得
          const r1 = await fetch("/api/resolve", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ url: urls[i] }),
          });
          const j1 = await r1.json().catch(() => ({}));
          if (!r1.ok) throw new Error(j1.error ?? `取得に失敗 (${r1.status})`);

          // 2) HTMLから商品情報を抜き出す
          const picked = pickFromHtml(j1.html);
          if (!picked.name) throw new Error("商品名を読み取れませんでした");

          // 3) 投稿文を生成（リンクは貼られたものをそのまま使う）
          const r2 = await fetch("/api/compose", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              product: {
                name: picked.name,
                price: picked.price ? `¥${Number(picked.price).toLocaleString("ja-JP")}` : "",
                priceValue: Number(picked.price) || 0,
                shop: picked.shop,
                features: picked.features,
                affiliateUrl: j1.postUrl,
                review: "",
                imageUrl: null,
                itemCode: j1.pageUrl,
                rank: i + 1,
              },
              url: j1.postUrl,
              hookIndex: i,
            }),
          });
          const j2 = await r2.json().catch(() => ({}));
          if (!r2.ok) throw new Error(j2.error ?? `生成に失敗 (${r2.status})`);

          const prod = j2.product;
          prod.rank = i + 1;
          acc.push({ product: prod, x: j2.x, threads: j2.threads, scores: j2.scores } as Item);
          setItems([...acc]);
          done = true;
        } catch (e) {
          lastError = (e as Error).message;
        }
      }
      if (!done) errs.push(`${i + 1}件目: ${lastError}`);
      setGenDone(i + 1);
    }
    setBusy(false);
    if (errs.length) setError(errs.join(" / "));
    if (acc.length > 0) {
      setStage(4);
      setSheet("review");
      setReviewIndex(0);
    }
  }

  /* ---------- 投稿 ---------- */
  async function publishAll() {
    setBusy(true);
    setError(null);
    setPostDone(0);
    let n = 0;
    for (let i = 0; i < items.length; i++) {
      // Buffer への連続投稿で弾かれないよう間隔を置く
      if (i > 0) await new Promise((r) => setTimeout(r, 2500));
      const it = items[i];
      try {
        const res = await fetch("/api/publish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            itemCode: it.product.itemCode,
            rank: it.product.rank,
            name: it.product.name,
            platforms: ["x", "threads"],
            texts: { x: it.x, threads: it.threads },
          }),
        });
        const j = await res.json();
        const rs = (j.results ?? []) as Array<{ status: string; message?: string }>;
        n += rs.filter((r) => r.status === "posted" || r.status === "duplicate").length;
        const bad = rs.find((r) => r.status === "error");
        if (bad) setError(bad.message ?? "投稿に失敗しました");
      } catch (e) {
        setError((e as Error).message);
      }
      setPostDone(n);
    }
    setBusy(false);
    await loadHistory();
  }

  function editText(field: "x" | "threads", value: string) {
    setItems((prev) => prev.map((it, i) => (i === reviewIndex ? { ...it, [field]: value } : it)));
  }

  /* ---------- ダイヤル ---------- */
  const dial = (() => {
    if (stage === 1) {
      return {
        progress: 0,
        total: 1,
        label: "ランキングを開く",
        sublabel: "STEP 1 / 4",
        icon: "↗",
        accent: "cyan" as const,
        onTap: () => {
          window.open(RANKING_URL, "_blank", "noopener");
          setStage(2);
        },
        disabled: false,
      };
    }
    if (stage === 2) {
      return {
        progress: urls.length,
        total: 10,
        label: urls.length ? `${urls.length}件 貼り付け済み` : "リンクを貼る",
        sublabel: "STEP 2 / 4",
        icon: urls.length ? String(urls.length) : "＋",
        accent: "cyan" as const,
        onTap: () => setSheet("input"),
        disabled: false,
      };
    }
    if (stage === 3) {
      return {
        progress: genDone,
        total: urls.length || 1,
        label: busy ? "生成中…" : "投稿文を生成",
        sublabel: busy ? `${genDone} / ${urls.length}` : "STEP 3 / 4",
        icon: busy ? "…" : "▶",
        accent: "cyan" as const,
        onTap: generate,
        disabled: urls.length === 0,
      };
    }
    const total = items.length * 2;
    return {
      progress: postDone,
      total: total || 1,
      label: busy ? "投稿中…" : postDone >= total && total > 0 ? "投稿完了" : "まとめて投稿",
      sublabel: busy ? `${postDone} / ${total}` : postDone >= total && total > 0 ? "DONE" : "STEP 4 / 4",
      icon: postDone >= total && total > 0 ? "✓" : busy ? "…" : "⚡",
      accent: postDone >= total && total > 0 ? ("ok" as const) : ("amber" as const),
      onTap: () =>
        setModal({
          text: `${items.length}商品を X と Threads へ、合計${total}件投稿します。よろしいですか？`,
          run: () => void publishAll(),
        }),
      disabled: items.length === 0,
    };
  })();

  const cur = items[reviewIndex];

  return (
    <div className="stage">
      <header className="stage-head">
        <div className="brand">
          <div className="brand-mark">
            <span>A²</span>
          </div>
          <div>
            <h1>A²</h1>
            <div className="sub mono">AUTO AFFILIATE</div>
          </div>
        </div>
        <a className="head-link mono" href="/connect">
          ⚙ CONNECT
        </a>
      </header>

      <main className="stage-main">
        <Dial {...dial} busy={busy} />
        {error && <div className="stage-err mono">! {error}</div>}
        <div className="dots">
          {([1, 2, 3, 4] as Stage[]).map((s) => (
            <button
              key={s}
              className={`dot${stage === s ? " on" : ""}${s < stage ? " done" : ""}`}
              onClick={() => {
                if (s === 3 && urls.length === 0) return;
                if (s === 4 && items.length === 0) return;
                setStage(s);
              }}
              aria-label={`STEP ${s}`}
            />
          ))}
        </div>
      </main>

      <nav className="stage-foot">
        <button className="foot-btn mono" onClick={() => setSheet("input")} disabled={busy}>
          LINKS<b>{urls.length}</b>
        </button>
        <button
          className="foot-btn mono"
          onClick={() => items.length && setSheet("review")}
          disabled={busy || items.length === 0}
        >
          POSTS<b>{items.length}</b>
        </button>
        <button className="foot-btn mono" onClick={() => setSheet("history")} disabled={busy}>
          SENT<b>{history.length}</b>
        </button>
      </nav>

      {/* ── リンク入力 ── */}
      <div className={`sheet${sheet === "input" ? " open" : ""}`}>
        <div className="sheet-bar">
          <span className="mono">PASTE AFFILIATE LINKS</span>
          <button className="sheet-x" onClick={() => setSheet(null)}>
            ✕
          </button>
        </div>
        <div className="sheet-body">
          <p className="sheet-note">
            楽天アフィリエイトで発行したリンク（a.r10.to/…）を1行に1つ・最大10件
          </p>
          <textarea
            className="url-input"
            value={urlText}
            onChange={(e) => setUrlText(e.target.value)}
            placeholder={"https://a.r10.to/xxxxxx\nhttps://a.r10.to/yyyyyy"}
            spellCheck={false}
            autoCapitalize="off"
          />
          <div className="sheet-actions">
            <span className={`mono sheet-count${urls.length ? " on" : ""}`}>{urls.length} / 10</span>
            <button
              className="btn btn-primary"
              disabled={urls.length === 0}
              onClick={() => {
                setSheet(null);
                setStage(3);
              }}
            >
              ▶ 確定して次へ
            </button>
          </div>
        </div>
      </div>

      {/* ── 生成結果 ── */}
      <div className={`sheet${sheet === "review" ? " open" : ""}`}>
        <div className="sheet-bar">
          <span className="mono">
            REVIEW {items.length ? `${reviewIndex + 1} / ${items.length}` : ""}
          </span>
          <button className="sheet-x" onClick={() => setSheet(null)}>
            ✕
          </button>
        </div>
        {cur && (
          <div className="sheet-body">
            <div className="rv-name">{cur.product.name}</div>
            <div className="rv-meta mono">
              <span className="price">{cur.product.price}</span>　{cur.product.shop}
            </div>

            <div className="scores">
              {(
                [
                  ["HOOK", "hook"],
                  ["CLARITY", "clarity"],
                  ["TRUST", "trust"],
                  ["CLICK", "click"],
                  ["SPAM", "spam"],
                ] as Array<[string, keyof Item["scores"]]>
              ).map(([l, k]) => (
                <div className="score" key={l}>
                  {l}
                  <b>{cur.scores[k]}</b>
                  <div className="bar">
                    <i style={{ width: `${cur.scores[k]}%` }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="platform-tabs">
              <button
                className={`tab-btn${plat === "x" ? " active" : ""}`}
                onClick={() => setPlat("x")}
              >
                X
              </button>
              <button
                className={`tab-btn${plat === "threads" ? " active" : ""}`}
                onClick={() => setPlat("threads")}
              >
                THREADS
              </button>
            </div>
            <textarea
              value={plat === "x" ? cur.x : cur.threads}
              onChange={(e) => editText(plat, e.target.value)}
            />

            <div className="sheet-actions">
              <button
                className="btn btn-ghost btn-sm"
                disabled={reviewIndex === 0}
                onClick={() => setReviewIndex((i) => Math.max(0, i - 1))}
              >
                ← 前
              </button>
              <button
                className="btn btn-ghost btn-sm"
                disabled={reviewIndex >= items.length - 1}
                onClick={() => setReviewIndex((i) => Math.min(items.length - 1, i + 1))}
              >
                次 →
              </button>
              <button
                className="btn btn-primary btn-sm"
                onClick={() => {
                  setSheet(null);
                  setStage(4);
                }}
              >
                ✓ 確認済み
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── 履歴 ── */}
      <div className={`sheet${sheet === "history" ? " open" : ""}`}>
        <div className="sheet-bar">
          <span className="mono">POST HISTORY</span>
          <button className="sheet-x" onClick={() => setSheet(null)}>
            ✕
          </button>
        </div>
        <div className="sheet-body">
          {history.length === 0 ? (
            <div className="empty">まだ投稿はありません</div>
          ) : (
            history.map((h) => (
              <div className="hist-row" key={h.id}>
                <span className="hist-name">{h.name.slice(0, 40)}</span>
                <span>
                  <a className="hist-plat" href={h.url} target="_blank" rel="noopener noreferrer">
                    {h.platform === "x" ? "X" : "THREADS"}
                  </a>
                  <span className="hist-time"> ・ {h.time}</span>
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {(sheet !== null || modal !== null) && (
        <div className="scrim" onClick={() => (modal ? setModal(null) : setSheet(null))} />
      )}

      <ConfirmModal
        open={modal !== null}
        text={modal?.text ?? ""}
        onCancel={() => setModal(null)}
        onConfirm={() => {
          modal?.run();
          setModal(null);
        }}
      />
    </div>
  );
}
