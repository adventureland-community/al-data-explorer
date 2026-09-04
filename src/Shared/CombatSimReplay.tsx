import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import {
  Box,
  IconButton,
  LinearProgress,
  Slider,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { useEffect, useMemo, useRef, useState } from "react";

import type { CustomGData } from "../GDataContext";
import type { CombatTimelineLog } from "../gameData/combat/combatTimelineEvents";
import {
  aurasActiveAt,
  damageDealtUpTo,
  lastCastAtOrBefore,
  recentCastsAt,
  sampleResourceAt,
} from "../gameData/combat/combatTimelineEvents";
import { resolveResultsRowSkin } from "../gameData/combat/combatSimSettingsSkins";
import { SkinImage } from "../ItemImage";
import { CombatSimTimeline } from "./CombatSimTimeline";

const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;

function formatClock(ms: number): string {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  return `${m}:${rem.toFixed(1).padStart(4, "0")}`;
}

function AuraChip({ G, auraKey, label }: { G: CustomGData; auraKey: string; label: string }) {
  const skin = resolveResultsRowSkin(G, auraKey);
  return (
    <Box
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.5,
        px: 0.75,
        py: 0.25,
        borderRadius: 0.75,
        border: "1px solid",
        borderColor: "divider",
        fontSize: "0.7rem",
        bgcolor: "action.hover",
      }}
    >
      {skin ? <SkinImage skin={skin} size={18} alt="" /> : null}
      {label}
    </Box>
  );
}

function AuraRow({
  G,
  title,
  empty,
  items,
}: {
  G: CustomGData;
  title: string;
  empty: string;
  items: { key: string; label: string }[];
}) {
  return (
    <Box sx={{ mt: 1.25 }}>
      <Typography variant="caption" color="text.secondary" display="block">
        {title}
      </Typography>
      {items.length === 0 ? (
        <Typography variant="caption" color="text.disabled">
          {empty}
        </Typography>
      ) : (
        <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.5, mt: 0.5 }}>
          {items.map((item) => (
            <AuraChip key={item.key} G={G} auraKey={item.key} label={item.label} />
          ))}
        </Box>
      )}
    </Box>
  );
}

/**
 * WowSims-style combat replay for one event-sim iteration.
 * AdventureLand has no arena positions in the log, so this is a fight HUD:
 * playhead, Hero / Target panels, cast stream, and live auras.
 */
export function CombatSimReplay({ G, log }: { G: CustomGData; log: CombatTimelineLog }) {
  const duration = Math.max(log.durationMs, 1);
  const [tMs, setTMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const tRef = useRef(0);
  const lastFrame = useRef<number | null>(null);

  useEffect(() => {
    tRef.current = tMs;
  }, [tMs]);

  useEffect(() => {
    if (!playing) {
      lastFrame.current = null;
      return;
    }
    let raf = 0;
    const tick = (now: number) => {
      const prev = lastFrame.current ?? now;
      lastFrame.current = now;
      const next = Math.min(duration, tRef.current + (now - prev) * speed);
      setTMs(next);
      tRef.current = next;
      if (next >= duration) {
        setPlaying(false);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, duration]);

  const mpSeries = useMemo(() => log.resources.find((r) => r.key === "mp"), [log.resources]);
  const playerHpSeries = useMemo(
    () => log.resources.find((r) => r.key === "player_hp"),
    [log.resources],
  );
  const targetHpSeries = useMemo(() => log.resources.find((r) => r.key === "hp"), [log.resources]);
  const mp = sampleResourceAt(mpSeries, tMs);
  const mpMax = Math.max(1, mpSeries?.max ?? 1);
  const playerHp = sampleResourceAt(playerHpSeries, tMs);
  const playerHpMax = Math.max(1, playerHpSeries?.max ?? 1);
  const targetHp = sampleResourceAt(targetHpSeries, tMs);
  const targetHpMax = Math.max(1, targetHpSeries?.max ?? 1);
  const dmg = damageDealtUpTo(log, tMs);
  const dps = tMs > 0 ? (dmg * 1000) / tMs : 0;
  const auras = aurasActiveAt(log, tMs);
  const playerAuras = auras.filter((a) => a.side === "player");
  const targetAuras = auras.filter((a) => a.side === "target");
  const lastCast = lastCastAtOrBefore(log, tMs);
  const recent = recentCastsAt(log, tMs, 2500);
  const lastCastSkin = lastCast ? resolveResultsRowSkin(G, lastCast.key) : undefined;

  return (
    <Stack spacing={1.5}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          gap: 1,
          flexWrap: "wrap",
        }}
      >
        <IconButton
          size="small"
          color="primary"
          aria-label={playing ? "Pause replay" : "Play replay"}
          onClick={() => {
            if (tMs >= duration) setTMs(0);
            setPlaying((p) => !p);
          }}
        >
          {playing ? <PauseIcon /> : <PlayArrowIcon />}
        </IconButton>
        <Typography variant="body2" sx={{ fontVariantNumeric: "tabular-nums", minWidth: 92 }}>
          {formatClock(tMs)} / {formatClock(duration)}
        </Typography>
        <ToggleButtonGroup
          exclusive
          size="small"
          value={speed}
          onChange={(_, v) => {
            if (v != null) setSpeed(v);
          }}
          aria-label="Replay speed"
        >
          {SPEEDS.map((s) => (
            <ToggleButton key={s} value={s} sx={{ px: 1, py: 0.25, fontSize: "0.7rem" }}>
              {s}×
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>

      <Slider
        size="small"
        min={0}
        max={duration}
        step={16}
        value={tMs}
        aria-label="Replay time"
        onChange={(_, v) => {
          setPlaying(false);
          setTMs(v as number);
        }}
      />

      <CombatSimTimeline
        G={G}
        log={log}
        playheadMs={tMs}
        showZoom
        onPlayheadChange={(next) => {
          setPlaying(false);
          setTMs(next);
        }}
      />

      <Box
        sx={{
          display: "grid",
          gap: 1.5,
          gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" },
        }}
      >
        <Box
          sx={{
            p: 1.5,
            borderRadius: 1,
            border: 1,
            borderColor: "divider",
            bgcolor: "#12141a",
          }}
        >
          <Typography variant="overline" color="text.secondary">
            Hero
          </Typography>
          <Typography variant="h6" sx={{ fontVariantNumeric: "tabular-nums", lineHeight: 1.2 }}>
            {dps.toFixed(1)} DPS
          </Typography>
          <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
            {dmg.toFixed(0)} damage this fight
          </Typography>
          {playerHpSeries && (
            <>
              <Typography variant="caption" color="text.secondary">
                {playerHpSeries.label} {playerHp.toFixed(0)} / {playerHpMax.toFixed(0)}
              </Typography>
              <LinearProgress
                variant="determinate"
                value={Math.min(100, (playerHp / playerHpMax) * 100)}
                sx={{
                  mt: 0.5,
                  mb: 0.75,
                  height: 8,
                  borderRadius: 1,
                  bgcolor: "rgba(62,207,142,0.15)",
                  "& .MuiLinearProgress-bar": { bgcolor: "#3ecf8e" },
                }}
              />
            </>
          )}
          {mpSeries && (
            <>
              <Typography variant="caption" color="text.secondary">
                {mpSeries.label} {mp.toFixed(0)} / {mpMax.toFixed(0)}
              </Typography>
              <LinearProgress
                variant="determinate"
                value={Math.min(100, (mp / mpMax) * 100)}
                sx={{
                  mt: 0.5,
                  height: 8,
                  borderRadius: 1,
                  bgcolor: "rgba(46,147,250,0.15)",
                  "& .MuiLinearProgress-bar": { bgcolor: "#2E93fA" },
                }}
              />
            </>
          )}
          <AuraRow
            G={G}
            title="Buffs"
            empty="No player auras"
            items={playerAuras.map((a) => ({ key: a.key, label: a.label }))}
          />
        </Box>

        <Box
          sx={{
            p: 1.5,
            borderRadius: 1,
            border: 1,
            borderColor: "divider",
            bgcolor: "#12141a",
          }}
        >
          <Typography variant="overline" color="text.secondary">
            Target
          </Typography>
          {targetHpSeries ? (
            <>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mt: 0.5 }}>
                {targetHpSeries.label} {targetHp.toFixed(0)} / {targetHpMax.toFixed(0)}
              </Typography>
              <LinearProgress
                variant="determinate"
                value={Math.min(100, (targetHp / targetHpMax) * 100)}
                sx={{
                  mt: 0.5,
                  mb: 0.75,
                  height: 8,
                  borderRadius: 1,
                  bgcolor: "rgba(224,85,85,0.15)",
                  "& .MuiLinearProgress-bar": { bgcolor: "#e05555" },
                }}
              />
            </>
          ) : (
            <Typography variant="caption" color="text.disabled" display="block" sx={{ mt: 0.5 }}>
              No target HP series
            </Typography>
          )}
          <AuraRow
            G={G}
            title="Debuffs"
            empty="No target auras"
            items={targetAuras.map((a) => ({ key: a.key, label: a.label }))}
          />
        </Box>
      </Box>

      <Box
        sx={{
          p: 1.5,
          borderRadius: 1,
          border: 1,
          borderColor: "divider",
          bgcolor: "#12141a",
        }}
      >
        <Typography variant="overline" color="text.secondary">
          Cast stream
        </Typography>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, mt: 0.75, mb: 1, minHeight: 28 }}>
          {lastCastSkin ? <SkinImage skin={lastCastSkin} size={28} alt="" /> : null}
          <Typography variant="body2">
            {lastCast
              ? `${lastCast.label}${
                  lastCast.kind === "miss" ? " (miss)" : ""
                } · ${lastCast.damage.toFixed(0)}`
              : "Waiting for first hit…"}
          </Typography>
        </Box>
        <Box
          component="ul"
          sx={{
            m: 0,
            pl: 0,
            listStyle: "none",
            maxHeight: 160,
            overflow: "auto",
          }}
        >
          {recent.length === 0 ? (
            <Typography variant="caption" color="text.secondary">
              No casts in the last 2.5s.
            </Typography>
          ) : (
            [...recent].reverse().map((c) => {
              const skin = resolveResultsRowSkin(G, c.key);
              return (
                <Box
                  component="li"
                  key={c.id}
                  sx={{
                    display: "flex",
                    alignItems: "center",
                    gap: 0.75,
                    py: 0.35,
                    fontSize: "0.75rem",
                    color: "text.secondary",
                  }}
                >
                  {skin ? <SkinImage skin={skin} size={18} alt="" /> : null}
                  <span>
                    {formatClock(c.tMs)} · {c.label}
                    {c.kind === "miss" ? " miss" : ` ${c.damage.toFixed(0)}`}
                  </span>
                </Box>
              );
            })
          )}
        </Box>
      </Box>
    </Stack>
  );
}
