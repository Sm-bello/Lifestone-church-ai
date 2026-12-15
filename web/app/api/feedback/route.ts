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
  id: "cmd-release-alert-v1.3.4",
  nodeId: "global-broadcast",
  signature: "LS-CMD-OFFICIAL-V134",
  sender: "developer",
  senderName: "Lifestone Command Center",
  category: "update-notice",
  isUpdateNotice: true,
  releaseVersion: "1.3.4",
  text: "New Build in Town — Lifestone v1.3.4 is now live! Adds hymn #2938 'Praise God, From Whom All Blessings Flow (Doxology)' via ~19–24 MB Smart In-App Delta Updates, native CORS-free update detection, 3-step quick search & instant Audio Mode.",
  timestamp: 1765770000000,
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
