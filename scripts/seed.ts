// ---------------------------------------------------------------
// 1000 台 × 1 分ごと × 7 日分（約 1,008 万件）を書き込む
//   pnpm seed [--devices 1000] [--days 7] [--end <epoch ms>] [--start <epoch ms>] [--concurrency 48]
// 注意: オンデマンドの書き込みで約 $7 かかる（ap-northeast-1、1,008 万件）
// 値はデバイスの番号と時刻だけで決まる。途中で止まったら、表示された時刻を --start に指定して再開する（--end も同じ値を指定する）
// ---------------------------------------------------------------
import { parseArgs } from 'node:util';
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { BatchWriteCommand, DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb';

const { values: args } = parseArgs({
  options: {
    devices: { type: 'string', default: '1000' },
    days: { type: 'string', default: '7' },
    end: { type: 'string' },
    start: { type: 'string' },
    concurrency: { type: 'string', default: '48' },
  },
});
const TABLE = 'grafana-ductus-1000-devices-benchmark-devices';
const STEP = 60_000;
const DEVICES = Number(args.devices);
const doc = DynamoDBDocumentClient.from(new DynamoDBClient({ region: process.env.AWS_REGION ?? 'ap-northeast-1', maxAttempts: 10 }));

const end = args.end ? Number(args.end) : Math.floor(Date.now() / STEP) * STEP;
const first = Math.ceil((end - Number(args.days) * 86_400_000 + STEP) / STEP) * STEP;
const start = args.start ? Number(args.start) : first;

const id = (n: number) => `device-${String(n).padStart(4, '0')}`;
// 1 日周期の波に、デバイスごとのずれを足す
const item = (n: number, t: number) => {
  const phase = ((t % 86_400_000) / 86_400_000) * 2 * Math.PI + n * 0.01;
  return {
    deviceId: id(n),
    ts: t,
    temperature: Math.round((22 + (n % 10) * 0.3 + 4 * Math.sin(phase)) * 10) / 10,
    humidity: Math.round((50 + (n % 7) - 10 * Math.sin(phase)) * 10) / 10,
  };
};

// 25 件ずつ書く。書けなかった分（UnprocessedItems）は、待ってから書き直す
async function write(items: Record<string, unknown>[]): Promise<void> {
  let req = { [TABLE]: items.map((Item) => ({ PutRequest: { Item } })) };
  for (let wait = 50; ; wait = Math.min(wait * 2, 5000)) {
    // スロットリングや一時的なエラー（InternalServerError など）でも止めずに、同じ内容を書き直す
    const res = await doc.send(new BatchWriteCommand({ RequestItems: req })).catch((e: Error) => {
      console.log(`retry: ${e.name}`);
      return undefined;
    });
    const rest = res ? res.UnprocessedItems?.[TABLE] : req[TABLE];
    if (!rest?.length) return;
    req = { [TABLE]: rest as (typeof req)[string] };
    await new Promise((r) => setTimeout(r, wait));
  }
}

function* batches(t: number): Generator<Record<string, unknown>[]> {
  for (let n = 1; n <= DEVICES; n += 25) {
    yield Array.from({ length: Math.min(25, DEVICES - n + 1) }, (_, i) => item(n + i, t));
  }
}

console.log(`${TABLE}: ${DEVICES} devices, ${new Date(start).toISOString()} - ${new Date(end).toISOString()} (--end ${end})`);
const began = Date.now();
let written = 0;
let t = start;
let cur = batches(t);
const next = (): Record<string, unknown>[] | undefined => {
  for (;;) {
    const b = cur.next();
    if (!b.done) return b.value;
    t += STEP;
    if (t > end) return undefined;
    if (t % 3_600_000 === 0) console.log(`${new Date().toISOString()} written ${written}, next --start ${t} (${new Date(t).toISOString()})`);
    cur = batches(t);
  }
};
await Promise.all(
  Array.from({ length: Number(args.concurrency) }, async () => {
    for (let b = next(); b; b = next()) {
      await write(b);
      written += b.length;
    }
  }),
);
console.log(`${written} items in ${Math.round((Date.now() - began) / 1000)}s`);
