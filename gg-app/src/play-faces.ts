import type { PlayChannelState, PlayCritter } from "./agent";
import { dotLookFor, freeLookFor, lookKey } from "./CritterMark";

const faceId = (channelId: string, project: string): string => `${channelId}\u0000${project}`;
const facesOf = new WeakMap<readonly PlayChannelState[], Map<string, PlayCritter>>();

/**
 * Every coder's face across all channels: its project's own critter, unless a captain or
 * another coder already looks like it, so no two critters in Play pass for each other.
 * Channels and projects go in the order they were made, so a face holds as others come.
 */
function coderFaces(channels: readonly PlayChannelState[]): Map<string, PlayCritter> {
  const known = facesOf.get(channels);
  if (known) return known;
  const taken = new Set(channels.map((c) => lookKey(c.lead.critter)));
  const faces = new Map<string, PlayCritter>();
  for (const c of channels) {
    for (const project of new Set([...c.folders, ...c.coders.map((k) => k.project)])) {
      const look = freeLookFor(project, c.lead.critter.tint, taken);
      taken.add(lookKey(look));
      faces.set(faceId(c.id, project), look);
    }
  }
  facesOf.set(channels, faces);
  return faces;
}

/** A coder's face: its project's critter, never in its captain's colour, nor anyone else's look. */
export function coderCritter(
  channels: readonly PlayChannelState[] | undefined,
  channel: Pick<PlayChannelState, "id" | "lead"> | null | undefined,
  project: string,
): PlayCritter {
  const face = channels && channel ? coderFaces(channels).get(faceId(channel.id, project)) : null;
  return face ?? dotLookFor(project, channel?.lead.critter.tint);
}
