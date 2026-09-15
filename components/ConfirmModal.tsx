"use client";

export function ConfirmModal({
  open,
  text,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  text: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className={`modal-bg${open ? " active" : ""}`} onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <p>{text}</p>
        <div className="modal-actions">
          <button className="btn btn-ghost" onClick={onCancel}>
            キャンセル
          </button>
          <button className="btn btn-primary" onClick={onConfirm}>
            ▶ 実行する
          </button>
        </div>
      </div>
    </div>
  );
}
