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
  id: "cmd-release-alert-v1.3.7",
  nodeId: "global-broadcast",
  signature: "LS-CMD-OFFICIAL-V137",
  sender: "developer",
  senderName: "Lifestone Command Center",
  category: "update-notice",
  isUpdateNotice: true,
  releaseVersion: "1.3.7",
  text: "New Build in Town — Lifestone v1.3.7 is now live! All 438 cleared offline World Mode Bible packs are published and ready to download on both Standard & Lite (with automatic catalog refresh), plus Audio Bible playback fixes for authenticated .m3u8 MP3 playlists, same-Bible sibling audio fallback, mixed-testament matching, and Full/NT/Portions coverage badges.",
  timestamp: 1797395580000,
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
