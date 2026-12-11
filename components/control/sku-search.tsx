"use client";

import { useState, type FormEvent } from "react";
import { type DeskProps } from "./common";

export function SkuSearch<T extends string>({ q: initial, state: initialState, options, label, move }: {
  q: string; state: T; options: Record<T, string>; label: string; move: (args: { q: string; page: number; sku: null; proofPage: number }, state: T, anchor?: Parameters<DeskProps["move"]>[1]) => void;
}) {
  const [q, setQ] = useState(initial), [state, setState] = useState(initialState);
  function submit(e: FormEvent) { e.preventDefault(); move({ q, page: 1, sku: null, proofPage: 1 }, state, "kontrol-liste"); }
  return <form className="analysis-search control-search" aria-label={label} onSubmit={submit}>
    <label className="field-label"><span>Ürün veya SKU</span><input className="ledger-select" type="search" value={q} maxLength={80} placeholder="Ürün, SKU veya kanal…" onChange={(e) => setQ(e.target.value)} /></label>
    <label className="field-label"><span>{label}</span><select className="ledger-select" value={state} onChange={(e) => setState(e.target.value as T)}>{Object.entries<string>(options).map(([k, text]) => <option key={k} value={k}>{text}</option>)}</select></label>
    <button type="submit" className="button button-neutral">Ürünleri filtrele</button>
  </form>;
}
