import { NextResponse } from "next/server";
import {
  getCommandStore,
  CORS_HEADERS,
  type FeedbackMessage,
  type BeaconNode,
} from "../../_lib/command-store";

export const dynamic = "force-static";
export const revalidate = false;

const LATEST_RELEASE_BROADCAST_NOTICE: FeedbackMessage = {
  id: "cmd-release-alert-v1.3.3",
  nodeId: "global-broadcast",
  signature: "LS-CMD-OFFICIAL-V133",
  sender: "developer",
  senderName: "Lifestone Command Center",
  category: "update-notice",
  isUpdateNotice: true,
  releaseVersion: "1.3.3",
  text: "New Build in Town — Lifestone v1.3.3 is now live! Fixes WebView2 CORS 403 update checks via native Rust GitHub release detection so future updates always pop up reliably, plus 3-step Book → Chapter → Verse search, instant Audio Mode & ~19–24 MB Smart Updates.",
  timestamp: 1765745000000,
};

export async function GET() {
  const store = getCommandStore();
  const threads: Array<{
    nodeId: string;
    node: BeaconNode | null;
    messages: FeedbackMessage[];
    lastUpdatedAt: number;
  }> = [];

  for (const [id, messages] of store.messagesByNode.entries()) {
    const lastMsg = messages[messages.length - 1];
    threads.push({
      nodeId: id,
      node: store.nodes.get(id) || null,
      messages,
      lastUpdatedAt: lastMsg ? lastMsg.timestamp : 0,
    });
  }

  threads.sort((a, b) => b.lastUpdatedAt - a.lastUpdatedAt);

  return NextResponse.json(
    {
      threads,
      messages: [LATEST_RELEASE_BROADCAST_NOTICE],
    },
    { headers: CORS_HEADERS }
  );
}
