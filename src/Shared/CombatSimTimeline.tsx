import { Box, Typography } from "@mui/material";

import type { CombatTimelineEvent } from "../gameData/combat/combatTimelineEvents";
import { buildTimelineLanes } from "../gameData/combat/combatTimelineEvents";

const LANE_H = 28;
const LABEL_W = 120;
const CHART_H_PAD = 8;

/**
 * WowSims-inspired cast timeline (one event-sim iteration).
 * Full aura Gantt is later; this shows auto + skill markers.
 */
export function CombatSimTimeline({
  events,
  durationMs,
}: {
  events: CombatTimelineEvent[];
  durationMs: number;
}) {
  const lanes = buildTimelineLanes(events);
  const duration = Math.max(durationMs, 1);
  const widthPx = Math.max(480, Math.min(1200, Math.round(duration / 25)));

  if (lanes.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 2 }}>
        No cast markers in this run.
      </Typography>
    );
  }

  return (
    <Box>
      <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
        One event-sim iteration · {events.length} markers · {(duration / 1000).toFixed(0)}s. Scroll
        horizontally. Aura windows and Replay HUD come next.
      </Typography>
      <Box
        sx={{
          overflowX: "auto",
          border: 1,
          borderColor: "divider",
          borderRadius: 1,
          bgcolor: "background.paper",
        }}
      >
        <Box sx={{ position: "relative", minWidth: LABEL_W + widthPx, pb: 2 }}>
          <Box
            sx={{
              display: "flex",
              borderBottom: 1,
              borderColor: "divider",
              pl: `${LABEL_W}px`,
              height: 22,
            }}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((f) => (
              <Typography
                key={f}
                variant="caption"
                color="text.secondary"
                sx={{
                  position: "absolute",
                  left: LABEL_W + f * widthPx,
                  transform: "translateX(-50%)",
                  fontSize: "0.65rem",
                }}
              >
                {(f * duration) / 1000}s
              </Typography>
            ))}
          </Box>
          {lanes.map((lane) => (
            <Box
              key={lane.key}
              sx={{
                display: "flex",
                alignItems: "stretch",
                height: LANE_H,
                borderBottom: "1px solid",
                borderColor: "divider",
              }}
            >
              <Typography
                variant="caption"
                sx={{
                  width: LABEL_W,
                  flexShrink: 0,
                  px: 1,
                  display: "flex",
                  alignItems: "center",
                  fontSize: "0.7rem",
                  borderRight: 1,
                  borderColor: "divider",
                  bgcolor: "action.hover",
                }}
                noWrap
                title={lane.label}
              >
                {lane.label}
              </Typography>
              <Box sx={{ position: "relative", flex: 1, minWidth: widthPx }}>
                {lane.events.map((ev) => {
                  const left = (ev.tMs / duration) * widthPx;
                  const isMiss = ev.kind === "miss";
                  return (
                    <Box
                      key={ev.id}
                      title={`${ev.label} @ ${(ev.tMs / 1000).toFixed(2)}s${
                        ev.damage > 0 ? ` · ${ev.damage.toFixed(0)} dmg` : isMiss ? " · miss" : ""
                      }`}
                      sx={{
                        position: "absolute",
                        left,
                        top: CHART_H_PAD,
                        width: 6,
                        height: LANE_H - CHART_H_PAD * 2,
                        borderRadius: 0.5,
                        bgcolor: isMiss
                          ? "error.main"
                          : ev.kind === "auto"
                          ? "warning.main"
                          : "primary.main",
                        opacity: 0.9,
                      }}
                    />
                  );
                })}
              </Box>
            </Box>
          ))}
        </Box>
      </Box>
    </Box>
  );
}
