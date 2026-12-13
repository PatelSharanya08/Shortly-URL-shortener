import { z } from 'zod';
import { tags } from './schema';
export type Tags = z.infer<typeof tags>;
export interface Tracking extends Tags {
  workspace_id: string;
  campaign_id: string;
  link_id: string;
}
export function trackingUrl(destination: string, fields: Tags) {
  const url = new URL(destination);
  for (const key of Object.keys(tags.shape) as (keyof Tags)[]) {
    if (fields[key]) url.searchParams.set(key, fields[key]!);
  }
  return url.toString();
}

// Snapshot effective values, including tags the destination already contained.
export function effectiveTags(destination: URL): Tags {
  const result: Tags = {};
  for (const key of Object.keys(tags.shape) as (keyof Tags)[])
    result[key] = destination.searchParams.get(key);
  return result;
}
