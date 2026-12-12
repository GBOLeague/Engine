"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import {
  ABILITY_NAME, BATTER_ABILITY_KEYS, LINEUP_POSITIONS, PITCHER_ABILITY_KEYS, PITCHER_ROLES, POSITION_NAME, ROLE_NAME,
  validateRoster,
} from "../../../../../league/leagueDocs.ts";
import type { AbilityDoc, PitcherRole, PlayerDoc, TeamDoc } from "../../../../../league/leagueDocs.ts";
import type { LineupPosition } from "../../../../../engine/types.ts";
import { HAND_NAME } from "../../../../../league/handedness.ts";
import type { Hand } from "../../../../../league/handedness.ts";
import { loadLeagueDocs, saveTeam } from "../../../../../lib/firebase/leagueData.ts";
import { errorText, useAsync } from "../../../../../lib/useAsync.ts";

interface Draft {
  team: TeamDoc;
  players: PlayerDoc[];
  abilities: AbilityDoc[];
}

const inputClass = "rounded border border-neutral-300 px-2 py-1 text-sm";

export default function TeamPage() {
  const { teamId } = useParams<{ teamId: string }>();
  const { data, error, loading, reload } = useAsync(loadLeagueDocs);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const team = data?.teams.find((t) => t.id === teamId);
    if (!data || !team) return setDraft(null);
    const players = data.players.filter((p) => p.teamId === teamId);
    const ids = new Set(players.map((p) => p.id));
    setDraft(structuredClone({ team, players, abilities: data.abilities.filter((a) => ids.has(a.playerId)) }));
    setDirty(false);
  }, [data, teamId]);

  function change(fn: (d: Draft) => void) {
    setDraft((d) => {
      if (!d) return d;
      const next = structuredClone(d);
      fn(next);
      return next;
    });
    setDirty(true);
    setSaved(false);
  }
  const editPlayer = (id: string, patch: Partial<{ name: string; lineupOrder: number; position: LineupPosition; role: PitcherRole; throws: Hand; bats: Hand }>) =>
    change((d) => Object.assign(d.players.find((p) => p.id === id)!, patch));
  const editAbility = (id: string, key: string, value: string) =>
    change((d) => {
      const a = d.abilities.find((x) => x.playerId === id)!.abilities as unknown as Record<string, number>;
      a[key] = value === "" ? NaN : Number(value);
    });

  async function save() {
    if (!draft || !data) return;
    const team = { ...draft.team, name: draft.team.name.trim(), stadiumName: draft.team.stadiumName.trim() };
    const players = draft.players.map((p) => ({ ...p, name: p.name.trim() }));
    const errors = validateRoster(players, draft.abilities);
    if (!team.name) errors.push("구단 이름이 비어 있습니다");
    if (data.teams.some((t) => t.id !== team.id && t.name === team.name)) errors.push("다른 구단과 이름이 겹칩니다");
    const others = new Set(data.players.filter((p) => p.teamId !== team.id).map((p) => p.name));
    for (const p of players) if (others.has(p.name)) errors.push(`다른 구단 선수와 이름이 겹칩니다: ${p.name}`);
    setMessages(errors);
    if (errors.length > 0) return;

    setBusy(true);
    try {
      await saveTeam(team, players, draft.abilities);
      setSaved(true);
      reload();
    } catch (e) {
      setMessages([errorText(e)]);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p role="alert" className="text-red-700">{error}</p>;
  if (!draft) return <p className="text-neutral-500">{loading ? "불러오는 중…" : "구단을 찾을 수 없습니다."}</p>;

  const ability = (id: string) => draft.abilities.find((a) => a.playerId === id)?.abilities as unknown as Record<string, number> | undefined;
  const abilityCells = (p: PlayerDoc, keys: readonly string[]) =>
    keys.map((key) => {
      const v = ability(p.id)?.[key];
      return (
        <td key={key} className="px-1 py-1">
          <input
            type="number" min={0} max={100} aria-label={`${p.name} ${ABILITY_NAME[key]}`}
            value={v === undefined || Number.isNaN(v) ? "" : v}
            onChange={(e) => editAbility(p.id, key, e.target.value)}
            className={`${inputClass} w-16`}
          />
        </td>
      );
    });
  const nameCell = (p: PlayerDoc) => (
    <td className="px-1 py-1">
      <input aria-label={`${p.id} 이름`} value={p.name} onChange={(e) => editPlayer(p.id, { name: e.target.value })} className={`${inputClass} w-28`} />
    </td>
  );

  const handCells = (p: PlayerDoc) =>
    (["throws", "bats"] as const).map((key) => (
      <td key={key} className="px-1 py-1">
        <select aria-label={`${p.name} ${key === "throws" ? "투" : "타"}`} value={p[key] ?? ""} onChange={(e) => editPlayer(p.id, { [key]: (e.target.value || undefined) as Hand })} className={inputClass}>
          {!p[key] && <option value="">-</option>}
          <option value="R">{HAND_NAME.R}{key === "throws" ? "투" : "타"}</option>
          <option value="L">{HAND_NAME.L}{key === "throws" ? "투" : "타"}</option>
        </select>
      </td>
    ));

  // 화면을 연 시점의 순서를 유지해, 타순·역할을 바꾸는 중에 행이 움직이지 않게 한다
  const batters = draft.players.filter((p) => p.kind === "batter");
  const pitchers = draft.players.filter((p) => p.kind === "pitcher");
  const byOriginal = (list: PlayerDoc[]) =>
    [...list].sort((a, b) => originalIndex(data!.players, a) - originalIndex(data!.players, b));

  return (
    <>
      <Link href="/admin/teams" className="text-sm text-neutral-500 underline">← 구단 목록</Link>
      <div className="mt-3 flex flex-wrap items-end gap-4">
        <label className="text-sm">
          구단 이름
          <input value={draft.team.name} onChange={(e) => change((d) => { d.team.name = e.target.value; })} className={`${inputClass} mt-1 block w-56`} />
        </label>
        <label className="text-sm">
          홈 구장 이름
          <input value={draft.team.stadiumName} placeholder="미정" onChange={(e) => change((d) => { d.team.stadiumName = e.target.value; })} className={`${inputClass} mt-1 block w-56`} />
        </label>
        <button onClick={save} disabled={busy || !dirty} className="rounded bg-neutral-900 px-4 py-2 text-sm text-white disabled:opacity-40">
          {busy ? "저장 중…" : "저장"}
        </button>
        {saved && !dirty && <span role="status" className="text-sm text-green-700">저장했습니다</span>}
        {dirty && <span className="text-sm text-amber-700">저장하지 않은 변경이 있습니다</span>}
      </div>
      {messages.length > 0 && (
        <ul role="alert" className="mt-3 list-disc pl-5 text-sm text-red-700">
          {messages.map((m) => <li key={m}>{m}</li>)}
        </ul>
      )}

      <Roster title="타자" head={["타순", "수비", "이름", "투", "타", ...BATTER_ABILITY_KEYS.map((k) => ABILITY_NAME[k])]}>
        {byOriginal(batters).map((p) => p.kind === "batter" && (
          <tr key={p.id} className="border-t border-neutral-100">
            <td className="px-1 py-1">
              <select aria-label={`${p.name} 타순`} value={p.lineupOrder} onChange={(e) => editPlayer(p.id, { lineupOrder: Number(e.target.value) })} className={inputClass}>
                {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </td>
            <td className="px-1 py-1">
              <select aria-label={`${p.name} 수비 위치`} value={p.position} onChange={(e) => editPlayer(p.id, { position: e.target.value === "DH" ? "DH" : (Number(e.target.value) as LineupPosition) })} className={inputClass}>
                {LINEUP_POSITIONS.map((pos) => <option key={pos} value={pos}>{POSITION_NAME[pos]}</option>)}
              </select>
            </td>
            {nameCell(p)}
            {handCells(p)}
            {abilityCells(p, BATTER_ABILITY_KEYS)}
          </tr>
        ))}
      </Roster>

      <Roster title="투수" head={["역할", "이름", "투", "타", ...PITCHER_ABILITY_KEYS.map((k) => ABILITY_NAME[k])]}>
        {byOriginal(pitchers).map((p) => p.kind === "pitcher" && (
          <tr key={p.id} className="border-t border-neutral-100">
            <td className="px-1 py-1">
              <select aria-label={`${p.name} 역할`} value={p.role} onChange={(e) => editPlayer(p.id, { role: e.target.value as PitcherRole })} className={inputClass}>
                {PITCHER_ROLES.map((r) => <option key={r} value={r}>{ROLE_NAME[r]}</option>)}
              </select>
            </td>
            {nameCell(p)}
            {handCells(p)}
            {abilityCells(p, PITCHER_ABILITY_KEYS)}
          </tr>
        ))}
      </Roster>
    </>
  );
}

/** 저장된 타순·역할 기준의 표시 순서 */
function originalIndex(saved: PlayerDoc[], p: PlayerDoc): number {
  const o = saved.find((x) => x.id === p.id) ?? p;
  return o.kind === "batter" ? o.lineupOrder : PITCHER_ROLES.indexOf(o.role);
}

function Roster({ title, head, children }: { title: string; head: string[]; children: ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="text-lg font-bold">{title}</h2>
      <div className="mt-2 overflow-x-auto">
        <table className="text-sm">
          <thead>
            <tr>{head.map((h) => <th key={h} className="px-1 pb-1 text-left font-medium text-neutral-500">{h}</th>)}</tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
    </section>
  );
}
