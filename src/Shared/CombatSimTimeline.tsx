import { useMemo, useRef, useState } from "react";
import { Box, Slider, Stack, Typography } from "@mui/material";

import type { CustomGData } from "../GDataContext";
import type { CombatTimelineLog, TimelineLane } from "../gameData/combat/combatTimelineEvents";
import {
  buildTimelineLanes,
  timelineSeekMsFromClick,
  buildResourceCurvePaths,
} from "../gameData/combat/combatTimelineEvents";
import { resolveResultsRowSkin } from "../gameData/combat/combatSimSettingsSkins";
import { SkinImage } from "../ItemImage";
import { formatFightLogTime } from "./combatSimResultsModel";
import {
  TIMELINE_COLORS as COLORS,
  timelineAuraBarColor,
  timelineCastMarkerColor,
  timelineResourceFillColor,
} from "./combatSimTimelineColors";

const LABEL_W = 132;
const RULER_H = 28;
const CAST_LANE_H = 32;
const AURA_LANE_H = 26;
const RESOURCE_LANE_H = 44;
const PX_PER_SEC_DEFAULT = 28;
const PX_PER_SEC_MIN = 12;
const PX_PER_SEC_MAX = 64;

function laneSkinKey(lane: TimelineLane): string {
  if (lane.kind === "aura") {
    const parts = lane.key.split(":");
    return parts.length >= 3 ? parts.slice(2).join(":") : lane.key;
  }
  return lane.key;
}

function LaneLabel({ G, lane }: { G: CustomGData; lane: TimelineLane }) {
  const skin = lane.kind === "resource" ? undefined : resolveResultsRowSkin(G, laneSkinKey(lane));
  return (
    <Box
      title={lane.label}
      sx={{
        width: LABEL_W,
        flexShrink: 0,
        px: 1,
        display: "flex",
        alignItems: "center",
        gap: 0.5,
        borderRight: `1px solid ${COLORS.border}`,
        bgcolor: COLORS.labelBg,
        minWidth: 0,
      }}
    >
      {skin ? (
        <Box sx={{ flexShrink: 0, lineHeight: 0 }}>
          <SkinImage skin={skin} size={18} alt="" />
        </Box>
      ) : null}
      <Typography
        variant="caption"
        noWrap
        sx={{
          fontSize: "0.72rem",
          color: "rgba(255,255,255,0.82)",
          minWidth: 0,
        }}
      >
        {lane.label}
      </Typography>
    </Box>
  );
}

/**
 * WowSims-style rotation timeline: resource row, cast markers, aura duration bars.
 * Optional controlled playhead (Replay) or local click-to-seek (Timeline tab).
 */
export function CombatSimTimeline({
  G,
  log,
  playheadMs,
  onPlayheadChange,
  showZoom = true,
}: {
  G: CustomGData;
  log: CombatTimelineLog;
  /** Controlled playhead time (ms). When omitted, click-to-seek uses local state. */
  playheadMs?: number;
  onPlayheadChange?: (tMs: number) => void;
  showZoom?: boolean;
}) {
  const [pxPerSec, setPxPerSec] = useState(PX_PER_SEC_DEFAULT);
  const [localPlayhead, setLocalPlayhead] = useState(0);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const duration = Math.max(log.durationMs, 1);
  const widthPx = Math.max(420, (duration / 1000) * pxPerSec);
  const tMs = playheadMs ?? localPlayhead;
  const lanes = useMemo(() => buildTimelineLanes(log), [log]);
  const sections = useMemo(() => {
    const out: { section: string; lane: typeof lanes[number] }[] = [];
    let last = "";
    for (const lane of lanes) {
      const section =
        lane.kind === "resource"
          ? "Resources"
          : lane.kind === "cast"
          ? "Casts"
          : lane.side === "player"
          ? "Buffs"
          : "Debuffs";
      out.push({ section: section !== last ? section : "", lane });
      last = section || last;
    }
    return out;
  }, [lanes]);

  const secondMarks = useMemo(() => {
    const secs = Math.ceil(duration / 1000);
    const step = secs > 60 ? 10 : secs > 20 ? 5 : 1;
    const marks: number[] = [];
    for (let s = 0; s <= secs; s += step) {
      marks.push(s);
    }
    return marks;
  }, [duration]);

  const seekAtClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const next = timelineSeekMsFromClick(clientX, rect.left, rect.width, duration);
    if (onPlayheadChange) onPlayheadChange(next);
    else setLocalPlayhead(next);
  };

  if (lanes.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
        This run produced no timeline markers.
      </Typography>
    );
  }

  const playheadLeft = LABEL_W + (tMs / duration) * widthPx;

  return (
    <Stack spacing={1.25}>
      <Box
        sx={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
          flexWrap: "wrap",
        }}
      >
        <Typography variant="caption" color="text.secondary">
          One iteration · {log.casts.length} casts · {log.auras.length} auras ·{" "}
          {(duration / 1000).toFixed(0)}s
          {tMs > 0 || playheadMs != null
            ? ` · playhead ${formatFightLogTime(tMs)}`
            : " · click track to seek"}
        </Typography>
        {showZoom ? (
          <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, minWidth: 200 }}>
            <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: "nowrap" }}>
              Zoom
            </Typography>
            <Slider
              size="small"
              value={pxPerSec}
              min={PX_PER_SEC_MIN}
              max={PX_PER_SEC_MAX}
              onChange={(_, v) => setPxPerSec(v as number)}
              sx={{ width: 120 }}
              aria-label="Timeline zoom"
            />
          </Box>
        ) : null}
      </Box>

      <Box
        sx={{
          overflowX: "auto",
          border: `1px solid ${COLORS.border}`,
          borderRadius: 1,
          bgcolor: COLORS.canvas,
        }}
      >
        <Box sx={{ position: "relative", minWidth: LABEL_W + widthPx }}>
          <Box
            sx={{
              display: "flex",
              height: RULER_H,
              borderBottom: `1px solid ${COLORS.border}`,
              position: "sticky",
              top: 0,
              zIndex: 2,
              bgcolor: COLORS.labelBg,
            }}
          >
            <Box
              sx={{ width: LABEL_W, flexShrink: 0, borderRight: `1px solid ${COLORS.border}` }}
            />
            <Box
              ref={trackRef}
              onClick={(e) => seekAtClientX(e.clientX)}
              sx={{
                position: "relative",
                width: widthPx,
                height: "100%",
                cursor: "pointer",
              }}
              role="slider"
              aria-label="Timeline playhead"
              aria-valuemin={0}
              aria-valuemax={duration}
              aria-valuenow={tMs}
            >
              {secondMarks.map((s) => (
                <Box
                  key={s}
                  sx={{
                    position: "absolute",
                    left: (s * 1000 * widthPx) / duration,
                    top: 0,
                    bottom: 0,
                    borderLeft: `1px solid ${COLORS.border}`,
                    pl: 0.5,
                    pointerEvents: "none",
                  }}
                >
                  <Typography
                    variant="caption"
                    sx={{ color: COLORS.ruler, fontSize: "0.65rem", lineHeight: `${RULER_H}px` }}
                  >
                    {s}s
                  </Typography>
                </Box>
              ))}
            </Box>
          </Box>

          {sections.map(({ section, lane }, laneIndex) => {
            const laneH =
              lane.kind === "resource"
                ? RESOURCE_LANE_H
                : lane.kind === "aura"
                ? AURA_LANE_H
                : CAST_LANE_H;

            return (
              <Box key={lane.key}>
                {section ? (
                  <Box
                    sx={{
                      pl: 1.5,
                      py: 0.4,
                      bgcolor: COLORS.labelBg,
                      borderBottom: `1px solid ${COLORS.border}`,
                    }}
                  >
                    <Typography
                      variant="caption"
                      sx={{
                        color: COLORS.section,
                        fontSize: "0.65rem",
                        letterSpacing: "0.08em",
                        textTransform: "uppercase",
                      }}
                    >
                      {section}
                    </Typography>
                  </Box>
                ) : null}
                <Box
                  sx={{
                    display: "flex",
                    height: laneH,
                    borderBottom: `1px solid ${COLORS.border}`,
                    bgcolor: laneIndex % 2 === 0 ? COLORS.canvas : COLORS.laneAlt,
                  }}
                >
                  <LaneLabel G={G} lane={lane} />
                  <Box
                    onClick={(e) => seekAtClientX(e.clientX)}
                    sx={{
                      position: "relative",
                      width: widthPx,
                      height: "100%",
                      cursor: "pointer",
                    }}
                  >
                    {lane.kind === "resource" &&
                      (() => {
                        const curves = buildResourceCurvePaths({
                          samples: lane.samples,
                          durationMs: duration,
                          widthPx,
                          heightPx: RESOURCE_LANE_H,
                          max: lane.max,
                        });
                        if (!curves) return null;
                        const fill = timelineResourceFillColor(lane.key);
                        const tip = lane.samples
                          .map(
                            (s) =>
                              `${(s.tMs / 1000).toFixed(2)}s: ${s.value.toFixed(0)}/${lane.max}`,
                          )
                          .slice(0, 8)
                          .join(" · ");
                        return (
                          <Box
                            title={`${lane.label} · ${tip}${lane.samples.length > 8 ? "…" : ""}`}
                            sx={{
                              position: "absolute",
                              inset: 0,
                              pointerEvents: "none",
                            }}
                          >
                            <svg
                              viewBox={`0 0 ${widthPx} ${RESOURCE_LANE_H}`}
                              preserveAspectRatio="none"
                              width="100%"
                              height="100%"
                              style={{ display: "block" }}
                            >
                              <path d={curves.area} fill={fill} fillOpacity={0.35} />
                              <path
                                d={curves.line}
                                fill="none"
                                stroke={fill}
                                strokeWidth={1.5}
                                vectorEffect="non-scaling-stroke"
                              />
                            </svg>
                          </Box>
                        );
                      })()}

                    {lane.kind === "cast" &&
                      lane.events.map((ev) => {
                        const left = (ev.tMs / duration) * widthPx;
                        const color = timelineCastMarkerColor(ev.kind, ev.key);
                        const skin = resolveResultsRowSkin(G, ev.key);
                        const tip = `${ev.label} @ ${(ev.tMs / 1000).toFixed(2)}s${
                          ev.damage > 0
                            ? ` · ${ev.damage.toFixed(0)} dmg`
                            : ev.kind === "miss"
                            ? " · miss"
                            : ""
                        }`;
                        if (skin) {
                          return (
                            <Box
                              key={ev.id}
                              title={tip}
                              sx={{
                                position: "absolute",
                                left: left - 9,
                                top: "50%",
                                width: 18,
                                height: 18,
                                transform: "translateY(-50%)",
                                borderRadius: "3px",
                                overflow: "hidden",
                                boxShadow: `0 0 0 1.5px ${color}, 0 0 0 1px rgba(0,0,0,0.45)`,
                                bgcolor: "rgba(0,0,0,0.35)",
                                lineHeight: 0,
                                pointerEvents: "none",
                              }}
                            >
                              <SkinImage skin={skin} size={18} alt="" />
                            </Box>
                          );
                        }
                        return (
                          <Box
                            key={ev.id}
                            title={tip}
                            sx={{
                              position: "absolute",
                              left: left - 5,
                              top: "50%",
                              width: 10,
                              height: 10,
                              transform: "translateY(-50%) rotate(45deg)",
                              bgcolor: color,
                              border: "1px solid rgba(0,0,0,0.35)",
                              boxShadow: "0 0 0 1px rgba(255,255,255,0.12)",
                              pointerEvents: "none",
                            }}
                          />
                        );
                      })}

                    {lane.kind === "aura" &&
                      lane.windows.map((win) => {
                        const left = (win.startMs / duration) * widthPx;
                        const w = Math.max(2, ((win.endMs - win.startMs) / duration) * widthPx);
                        return (
                          <Box
                            key={`${win.startMs}-${win.endMs}`}
                            sx={{ position: "absolute", inset: 0, pointerEvents: "none" }}
                          >
                            <Box
                              title={`${lane.label} ${(win.startMs / 1000).toFixed(1)}s–${(
                                win.endMs / 1000
                              ).toFixed(1)}s`}
                              sx={{
                                position: "absolute",
                                left,
                                top: 6,
                                width: w,
                                height: AURA_LANE_H - 12,
                                bgcolor: timelineAuraBarColor(lane.key, lane.side),
                                borderRadius: 0.5,
                              }}
                            />
                            {win.ticks.map((tick) => (
                              <Box
                                key={tick}
                                sx={{
                                  position: "absolute",
                                  left: (tick / duration) * widthPx,
                                  top: 5,
                                  width: 1,
                                  height: AURA_LANE_H - 10,
                                  bgcolor: COLORS.auraTick,
                                }}
                              />
                            ))}
                          </Box>
                        );
                      })}
                  </Box>
                </Box>
              </Box>
            );
          })}

          {/* Playhead spans ruler + lanes (sticky over scroll). */}
          <Box
            sx={{
              position: "absolute",
              top: 0,
              bottom: 0,
              left: playheadLeft,
              width: 2,
              marginLeft: "-1px",
              bgcolor: COLORS.playhead,
              boxShadow: "0 0 6px rgba(255,214,102,0.55)",
              pointerEvents: "none",
              zIndex: 3,
            }}
          />
        </Box>
      </Box>
    </Stack>
  );
}
