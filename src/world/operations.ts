import { ItemId } from '../items/items';

export type OperationMode = 'campaign' | 'assault' | 'defense';
export type OperationMood = 'day' | 'dusk' | 'night';

export interface OperationDef {
  id: string;
  name: string;
  codename: string;
  sector: string;
  mode: OperationMode;
  mood: OperationMood;
  desc: string;
  brief: string;
  /** Deployment point. */
  spawn: { x: number; z: number; yaw: number };
  /** Campaign stage to start on (campaign only). */
  stage: number;
  /** Seconds to survive in defense mode. */
  defenseSeconds?: number;
  /** Extra kit handed out on deployment. */
  kit: { id: ItemId; count: number }[];
  /** Small unit label shown above the objective. */
  tag: string;
}

export const OPERATIONS: OperationDef[] = [
  {
    id: 'kilo',
    name: 'KILO VALLEY',
    codename: 'OPERATION KILO',
    sector: 'SECTOR 09 / DAYLIGHT',
    mode: 'campaign',
    mood: 'day',
    desc: 'Survive. You start with an M9 and a hatchet. Gather, build a camp, beat the siege, then raid the outpost for better guns.',
    brief: 'Survival campaign. Start with a pistol, scavenge weapons from enemies and caches, defend your camp, raid Outpost Kilo for the fuel cell and hold the relay.',
    spawn: { x: 26, z: 40, yaw: 0.09 },
    stage: 0,
    kit: [],
    tag: 'CAMPAIGN',
  },
  {
    id: 'blackout',
    name: 'NIGHT RAID',
    codename: 'OPERATION BLACKOUT',
    sector: 'SECTOR 09 / 02:40',
    mode: 'assault',
    mood: 'night',
    desc: 'No gathering. No building. A full combat loadout, a moonless night, and a dug-in garrison. Take the checkpoint, Outpost Kilo and the village depot to bleed their reinforcements.',
    brief: 'Assault. Capture and hold the checkpoint, Outpost Kilo and the village depot to drain enemy reinforcements, or clear the garrison outright.',
    spawn: { x: 74, z: 4, yaw: 0.15 },
    stage: 2,
    kit: [
      { id: 'medkit', count: 2 },
      { id: 'bandage', count: 3 },
      { id: 'ration', count: 3 },
      { id: 'ammo556', count: 120 },
      { id: 'ammo308', count: 30 },
      { id: 'ammo9', count: 90 },
      { id: 'ammo12g', count: 40 },
      { id: 'ammo44', count: 30 },
    ],
    tag: 'ASSAULT',
  },
  {
    id: 'laststand',
    name: 'LAST STAND',
    codename: 'OPERATION LAST LIGHT',
    sector: 'RIDGE RELAY / DUSK',
    mode: 'defense',
    mood: 'dusk',
    desc: 'The relay is live and every hostile in the valley knows it. Hold the ridge for 90 seconds while the uplink completes.',
    brief: 'Defense. Deploy at the ridge relay and survive five escalating waves for 90 seconds. No retreat, no respawn timer to waste.',
    spawn: { x: -103, z: -257, yaw: -2.55 },
    stage: 4,
    defenseSeconds: 90,
    kit: [
      { id: 'medkit', count: 2 },
      { id: 'bandage', count: 4 },
      { id: 'ration', count: 3 },
      { id: 'ammo556', count: 150 },
      { id: 'ammo308', count: 40 },
      { id: 'ammo9', count: 90 },
      { id: 'ammo12g', count: 48 },
      { id: 'ammo44', count: 36 },
    ],
    tag: 'DEFENSE',
  },
];

export function operationById(id: string): OperationDef {
  return OPERATIONS.find((o) => o.id === id) ?? OPERATIONS[0];
}
