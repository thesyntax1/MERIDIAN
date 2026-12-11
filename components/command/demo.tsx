"use client";

import { useMemo, useRef } from "react";
import { buildTaskJournal, taskHistoryCsv, taskHistoryPage } from "@/lib/command/history";
import { commandGuardExample, demoAgenda, demoChange, demoCommand, demoPayoutComparison, demoReview, demoStatementLines } from "@/lib/command/sample";
import { exampleRunwayComparison, exampleRunwayFields, exampleRunwaySchedule, sampleRunwayTransport } from "@/lib/command/runway-example";
import { initialDesk, type Decision } from "@/lib/command/model";
import { DecisionDesk, type CommandTransport } from "./desk";

export function DemoDecisionDesk() {
  const history = useRef<Decision[]>([]);
  const runway = useMemo(() => sampleRunwayTransport(), []);
  const transport = useMemo<CommandTransport>(() => ({
    runway, comparison: demoPayoutComparison, agenda: demoAgenda(() => history.current, runway.focused),
    history: {
      read: async (pick) => taskHistoryPage(buildTaskJournal(history.current, pick, "synthetic"), pick.page),
      csv: async (scope) => taskHistoryCsv(buildTaskJournal(history.current, scope, "synthetic")),
    },
    read: async (query) => demoCommand(query, history.current, runway.focused()),
    detail: async (scope) => demoReview(scope).review,
    brief: async (scope) => demoReview(scope, true).brief,
    statementLines: async (scope, signal) => { signal.throwIfAborted(); return demoStatementLines(scope); },
    save: async (change) => { const result = demoChange(change, history.current, runway.focused()); if (!result.duplicate) history.current = [...history.current, result.saved]; return result; },
  }), [runway]);
  return <DecisionDesk initial={demoCommand(initialDesk)} transport={transport} example={commandGuardExample} cashExample={{ fields: exampleRunwayFields, items: exampleRunwaySchedule, comparison: exampleRunwayComparison }} />;
}
