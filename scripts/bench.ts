// ---------------------------------------------------------------
// Ductus の /query を、台数 × 期間 × 集計の組み合わせで呼び、応答時間・読んだ件数・消費 RCU を記録する
//   TSAPI_ENDPOINT=https://.../v1 TSAPI_API_KEY=... pnpm bench --end <seed の --end> [--dataset devices] [--keys 1,5,20] [--ranges 1h,6h,24h,3d,7d] [--modes raw,5m,1h] [--runs 3] [--sleep 0]
// 応答キャッシュに当たらないように、回ごとに別のデバイスを指定する
// ---------------------------------------------------------------
import { parseArgs } from 'node:util';

const { values: args } = parseArgs({
  options: {
    end: { type: 'string' },
    keys: { type: 'string', default: '1,5,20' },
    ranges: { type: 'string', default: '1h,6h,24h,3d,7d' },
    modes: { type: 'string', default: 'raw,5m,1h' }, // raw / latest / 集計の区切り（agg=avg）
    runs: { type: 'string', default: '3' },
    offset: { type: 'string', default: '0' },
    dataset: { type: 'string', default: 'devices' },
    sleep: { type: 'string', default: '0' }, // 回の間に待つ秒数（同じデバイスを続けて読むとき、応答キャッシュ 30 秒を避ける） // 使うデバイスの開始位置（前に実行した分と重ならないようにする）
  },
});
const EP = process.env.TSAPI_ENDPOINT?.replace(/\/$/, '');
const KEY = process.env.TSAPI_API_KEY ?? '';
const end = Number(args.end);
const UNIT: Record<string, number> = { h: 3_600_000, d: 86_400_000 };
const ms = (s: string) => Number(s.slice(0, -1)) * UNIT[s.slice(-1)];
const id = (n: number) => `device-${String((n % 1000) + 1).padStart(4, '0')}`;

let used = Number(args.offset);
console.log('keys\trange\tmode\tstatus\tms(median)\tms(all)\titems\trcu\ttruncatedBy\tpoints\tKB\terror');
for (const n of args.keys.split(',').map(Number)) {
  for (const range of args.ranges.split(',')) {
    for (const mode of args.modes.split(',')) {
      const times: number[] = [];
      let last: { status: number; body: string } = { status: 0, body: '' };
      for (let r = 0; r < Number(args.runs); r++) {
        if (r > 0 && Number(args.sleep) > 0) await new Promise((x) => setTimeout(x, Number(args.sleep) * 1000));
        const keys = Array.from({ length: n }, (_, i) => id(used + i)).join(',');
        used += n;
        const q = new URLSearchParams({ dataset: args.dataset, key: keys, from: String(end - ms(range) + 1), to: String(end) });
        if (mode === 'latest') q.set('latest', '1');
        else if (mode !== 'raw') q.set('interval', mode);
        const t0 = performance.now();
        const res = await fetch(`${EP}/query?${q}`, { headers: { 'x-api-key': KEY } });
        const body = await res.text();
        times.push(Math.round(performance.now() - t0));
        last = { status: res.status, body };
      }
      let j: { meta?: Record<string, unknown>; error?: string; message?: string } = {};
      try {
        j = JSON.parse(last.body);
      } catch {
        j = { error: last.body.slice(0, 120).replace(/\s+/g, ' ') };
      }
      const m = j.meta ?? {};
      const sorted = [...times].sort((a, b) => a - b);
      console.log(
        [n, range, mode, last.status, sorted[Math.floor(sorted.length / 2)], times.join('/'), m.items ?? '', m.consumedRcu ?? '', m.truncatedBy ?? '', m.points ?? '', Math.round(last.body.length / 1024), j.error ?? j.message ?? ''].join('\t'),
      );
    }
  }
}
