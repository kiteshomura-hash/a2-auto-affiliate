"use client";

import { useCallback, useEffect, useState } from "react";
import { Dial } from "@/components/Dial";
import { ConfirmModal } from "@/components/ConfirmModal";
import { fetchProductInBrowser } from "@/lib/browserFetch";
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
  const [sheet, setSheet] = useState<"input" | "review" | "history" | "manual" | null>(null);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [plat, setPlat] = useState<"x" | "threads">("x");
  const [manual, setManual] = useState({ name: "", price: "", shop: "", features: "" });

  const urls = (urlText.match(RAKUTEN_LINK) ?? []).slice(0, 5);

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

    // 楽天はサーバーからのアクセスを拒否するため、
    // 商品情報の取得はブラウザ（この端末）で行う。
    const acc: Item[] = [];
    const errs: string[] = [];
    for (let i = 0; i < urls.length; i++) {
      try {
        // 1) 短縮リンク → 商品ページURL（サーバーで解決）
        const r1 = await fetch("/api/resolve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: urls[i] }),
        });
        const j1 = await r1.json().catch(() => ({}));
        if (!r1.ok) throw new Error(j1.error ?? `リンク解決に失敗 (${r1.status})`);

        // 2) 商品情報をブラウザで取得
        const picked = await fetchProductInBrowser(j1.pageUrl);

        // 3) 投稿文を生成（リンクは貼られたものをそのまま使う）
        const r3 = await fetch("/api/compose", {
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
        const j3 = await r3.json().catch(() => ({}));
        if (!r3.ok) throw new Error(j3.error ?? `生成に失敗 (${r3.status})`);

        const prod = j3.product;
        prod.rank = i + 1;
        acc.push({ product: prod, x: j3.x, threads: j3.threads, scores: j3.scores } as Item);
        setItems([...acc]);
      } catch (e) {
        errs.push(`${i + 1}件目: ${(e as Error).message}`);
      }
      setGenDone(i + 1);
    }
    setBusy(false);
    // 1件も作れなかった場合も理由を必ず表示する
    if (errs.length) setError(errs.join(" / "));
    if (acc.length > 0) {
      setStage(4);
      setSheet("review");
      setReviewIndex(0);
    } else if (urls.length > 0) {
      // 自動取得が全滅したら手入力へ誘導する
      setSheet("manual");
    }
  }

  /** 手入力した商品情報から生成する（自動取得が失敗した場合の確実な経路） */
  async function generateManual() {
    if (!manual.name.trim() || urls.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...manual, url: urls[0], hookIndex: items.length }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `生成に失敗 (${res.status})`);
      const it = { product: j.product, x: j.x, threads: j.threads, scores: j.scores } as Item;
      it.product.rank = items.length + 1;
      const next = [...items, it];
      setItems(next);
      setGenDone(next.length);
      setManual({ name: "", price: "", shop: "", features: "" });
      setStage(4);
      setSheet("review");
      setReviewIndex(next.length - 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /* ---------- 投稿 ---------- */
  async function publishAll() {
    setBusy(true);
    setError(null);
    setPostDone(0);
    let n = 0;
    for (let i = 0; i < items.length; i++) {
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

  /* ---------- ダイヤルの状態 ---------- */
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
        total: 5,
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
      {/* ヘッダー */}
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

      {/* 中央のダイヤル */}
      <main className="stage-main">
        <Dial {...dial} busy={busy} />

        {error && <div className="stage-err mono">! {error}</div>}

        {/* ステップのドット */}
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

      {/* 下部の操作 */}
      <nav className="stage-foot">
        <button
          className="foot-btn mono"
          onClick={() => setSheet("input")}
          disabled={busy}
        >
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

      {/* ── シート：リンク入力 ── */}
      <div className={`sheet${sheet === "input" ? " open" : ""}`}>
        <div className="sheet-bar">
          <span className="mono">PASTE AFFILIATE LINKS</span>
          <button className="sheet-x" onClick={() => setSheet(null)}>
            ✕
          </button>
        </div>
        <div className="sheet-body">
          <p className="sheet-note">
            楽天アフィリエイトで発行したリンク（a.r10.to/…）を1行に1つ・最大5件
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
            <span className={`mono sheet-count${urls.length ? " on" : ""}`}>{urls.length} / 5</span>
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

      {/* ── シート：生成結果の確認 ── */}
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

      {/* ── シート：手入力（自動取得が失敗した場合） ── */}
      <div className={`sheet${sheet === "manual" ? " open" : ""}`}>
        <div className="sheet-bar">
          <span className="mono">ENTER PRODUCT INFO</span>
          <button className="sheet-x" onClick={() => setSheet(null)}>
            ✕
          </button>
        </div>
        <div className="sheet-body">
          <p className="sheet-note">
            楽天がサーバーからの自動取得を拒否しました。商品ページを見ながら入力してください。
            <br />
            リンクは貼り付けたものがそのまま使われます。
          </p>

          <div className="conn-form">
            <label htmlFor="m-name">商品名（必須）</label>
            <input
              id="m-name"
              type="text"
              value={manual.name}
              onChange={(e) => setManual({ ...manual, name: e.target.value })}
              placeholder="骨取りサバ切身 1kg 訳あり"
            />

            <label htmlFor="m-price">価格</label>
            <input
              id="m-price"
              type="text"
              inputMode="numeric"
              value={manual.price}
              onChange={(e) => setManual({ ...manual, price: e.target.value })}
              placeholder="2990"
            />

            <label htmlFor="m-shop">ショップ名</label>
            <input
              id="m-shop"
              type="text"
              value={manual.shop}
              onChange={(e) => setManual({ ...manual, shop: e.target.value })}
              placeholder="越前かに職人甲羅組"
            />

            <label htmlFor="m-feat">特徴（／区切りで3つほど）</label>
            <input
              id="m-feat"
              type="text"
              value={manual.features}
              onChange={(e) => setManual({ ...manual, features: e.target.value })}
              placeholder="骨取り済み ／ 冷凍便 ／ 送料無料"
            />
          </div>

          <div className="sheet-actions">
            <button
              className="btn btn-primary"
              disabled={busy || !manual.name.trim()}
              onClick={generateManual}
            >
              {busy ? "生成中…" : "▶ この内容で生成"}
            </button>
          </div>
        </div>
      </div>

      {/* ── シート：履歴 ── */}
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
