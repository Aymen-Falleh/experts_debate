"use client";

import { useRef } from "react";
import { UiIcon } from "./icons";
import { History, useHistory } from "./Sidebar";

/** Past debates, behind one button, in a dark panel that belongs to the room. */
export function HistoryDrawer({ short = false }: { short?: boolean }) {
  const { items, load } = useHistory();
  const drawer = useRef<HTMLDialogElement>(null);
  const close = () => drawer.current?.close();
  const label = short ? "Debates" : "Your debates";
  return (
    <>
      <button type="button" className="history-open" aria-haspopup="dialog" onClick={() => drawer.current?.showModal()}>
        {label}
        {items.length > 0 && <><span className="history-count" aria-hidden="true">{items.length}</span><span className="sr-only">({items.length} saved)</span></>}
      </button>
      <dialog ref={drawer} className="drawer drawer-room" aria-label="Your debates" onClick={(e) => e.target === drawer.current && close()}>
        <div>
          <div className="cover-bar">
            <h2 className="wordmark">Your debates</h2>
            <button type="button" className="cover-icon" aria-label="Close" onClick={close}><UiIcon name="close" /></button>
          </div>
          <History items={items} load={load} onPick={close} />
        </div>
      </dialog>
    </>
  );
}
