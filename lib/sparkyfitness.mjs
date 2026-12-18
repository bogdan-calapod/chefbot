import { spawn } from 'node:child_process';
import { normText } from './util.mjs';
import { tokens } from './match.mjs';

function sqlStr(v) {
  if (v == null) return 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

function sqlTime(v) {
  return v ? sqlStr(v) : 'NULL';
}

function sqlDb(v) {
  const db = String(v || 'sparkyfitness').replace(/[^A-Za-z0-9_]/g, '');
  return db || 'sparkyfitness';
}

function runRemote(cfg, script) {
  const sf = cfg.sparkyfitness || {};
  const host = sf.sshHost || 'root@192.168.1.188';
  const lxc = Number(sf.lxc) || 113;
  const remote = `pct exec ${lxc} -- bash -s`;

  return new Promise((resolve, reject) => {
    const child = spawn('ssh', [
      '-o', 'BatchMode=yes',
      '-o', 'ConnectTimeout=10',
      host,
      remote,
    ], { stdio: ['pipe', 'pipe', 'pipe'] });

    let out = '';
    let err = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`SparkyFitness SQL failed (${code}): ${(err || out).trim().slice(0, 500)}`));
        return;
      }
      resolve(out.trim());
    });
    child.stdin.end(script);
  });
}

function runSql(cfg, sql) {
  const sf = cfg.sparkyfitness || {};
  const db = sqlDb(sf.db);
  const script = `su postgres -c "psql -d ${db} -v ON_ERROR_STOP=1 -qAt" <<'SQL'\n${sql}\nSQL\n`;
  return runRemote(cfg, script);
}

async function fetchFoods(cfg) {
  const sf = cfg.sparkyfitness || {};
  const sql = `
SELECT COALESCE(json_agg(row_to_json(t)), '[]'::json) FROM (
  SELECT
    f.id,
    f.name,
    f.brand,
    v.id AS variant_id,
    v.serving_size,
    v.serving_unit,
    (
      SELECT fe.quantity
      FROM food_entries fe
      WHERE fe.user_id = f.user_id
        AND fe.food_id = f.id
        AND fe.unit = v.serving_unit
      ORDER BY fe.entry_date DESC, fe.created_at DESC NULLS LAST
      LIMIT 1
    ) AS last_quantity,
    (
      SELECT max(fe.entry_date)
      FROM food_entries fe
      WHERE fe.user_id = f.user_id
        AND fe.food_id = f.id
    ) AS last_entry_date
  FROM foods f
  JOIN LATERAL (
    SELECT *
    FROM food_variants v
    WHERE v.food_id = f.id
    ORDER BY v.is_default DESC, v.created_at ASC
    LIMIT 1
  ) v ON true
  WHERE f.user_id = ${sqlStr(sf.userId)}
    AND f.is_custom = true
    AND f.brand = ${sqlStr(sf.brand || 'Chef Box')}
  ORDER BY f.name
) t;`;
  const out = await runSql(cfg, sql);
  const rows = JSON.parse(out || '[]');
  return Array.isArray(rows) ? rows : [];
}

function preferFood(a, b) {
  const ad = a.last_entry_date || '';
  const bd = b.last_entry_date || '';
  if (ad !== bd) return ad > bd;
  return String(a.id) < String(b.id);
}

function matchFood(foods, { target, dish }, stopwords = []) {
  const candidates = [target, dish].filter(Boolean);
  let best = null;

  for (const food of foods) {
    const ft = new Set(tokens(food.name, stopwords));
    if (!ft.size) continue;

    for (const candidate of candidates) {
      const ct = tokens(candidate, stopwords);
      if (!ct.length) continue;
      if (!ct.every((t) => ft.has(t))) continue;

      const extra = ft.size - ct.length;
      const exact = normText(food.name) === normText(candidate);
      const score = (exact ? 1000 : 0) + ct.length * 10 - extra;

      if (!best || score > best.score || (score === best.score && preferFood(food, best.food))) {
        best = { food, score };
      }
    }
  }

  return best ? best.food : null;
}

function insertSql(cfg, date, food) {
  const sf = cfg.sparkyfitness;
  const source = sf.source || 'chefbox';
  const sourceId = `${source}-${date}`;
  const user = sqlStr(sf.userId);
  const mealType = sqlStr(sf.mealTypeId);
  const day = sqlStr(date);

  return `
WITH src AS (
  SELECT
    f.id AS food_id,
    f.name AS food_name,
    f.brand AS brand_name,
    v.id AS variant_id,
    v.serving_size,
    v.serving_unit,
    COALESCE((
      SELECT fe.quantity
      FROM food_entries fe
      WHERE fe.user_id = f.user_id
        AND fe.food_id = f.id
        AND fe.unit = v.serving_unit
      ORDER BY fe.entry_date DESC, fe.created_at DESC NULLS LAST
      LIMIT 1
    ), v.serving_size) AS quantity,
    v.calories,
    v.protein,
    v.carbs,
    v.fat,
    v.saturated_fat,
    v.polyunsaturated_fat,
    v.monounsaturated_fat,
    v.trans_fat,
    v.cholesterol,
    v.sodium,
    v.potassium,
    v.dietary_fiber,
    v.sugars,
    v.vitamin_a,
    v.vitamin_c,
    v.calcium,
    v.iron,
    v.glycemic_index,
    v.custom_nutrients,
    v.allergens,
    v.traces,
    v.caffeine_mg,
    v.water_ml,
    v.alcohol_g
  FROM foods f
  JOIN food_variants v
    ON v.id = ${sqlStr(food.variant_id)}
   AND v.food_id = f.id
  WHERE f.id = ${sqlStr(food.id)}
    AND f.user_id = ${user}
)
INSERT INTO food_entries (
  user_id,
  food_id,
  variant_id,
  quantity,
  unit,
  entry_date,
  meal_type_id,
  created_by_user_id,
  food_name,
  brand_name,
  serving_size,
  serving_unit,
  calories,
  protein,
  carbs,
  fat,
  saturated_fat,
  polyunsaturated_fat,
  monounsaturated_fat,
  trans_fat,
  cholesterol,
  sodium,
  potassium,
  dietary_fiber,
  sugars,
  vitamin_a,
  vitamin_c,
  calcium,
  iron,
  glycemic_index,
  custom_nutrients,
  allergens,
  traces,
  source,
  source_id,
  entry_time,
  notes,
  images,
  caffeine_mg,
  water_ml,
  alcohol_g
)
SELECT
  ${user},
  src.food_id,
  src.variant_id,
  src.quantity,
  src.serving_unit,
  ${day},
  ${mealType},
  ${user},
  src.food_name,
  src.brand_name,
  src.serving_size,
  src.serving_unit,
  src.calories,
  src.protein,
  src.carbs,
  src.fat,
  src.saturated_fat,
  src.polyunsaturated_fat,
  src.monounsaturated_fat,
  src.trans_fat,
  src.cholesterol,
  src.sodium,
  src.potassium,
  src.dietary_fiber,
  src.sugars,
  src.vitamin_a,
  src.vitamin_c,
  src.calcium,
  src.iron,
  src.glycemic_index,
  COALESCE(src.custom_nutrients, '{}'::jsonb),
  src.allergens,
  src.traces,
  ${sqlStr(source)},
  ${sqlStr(sourceId)},
  ${sqlTime(sf.entryTime)},
  ${sqlStr(sf.notes || '')},
  '[]'::jsonb,
  src.caffeine_mg,
  src.water_ml,
  src.alcohol_g
FROM src
WHERE NOT EXISTS (
  SELECT 1
  FROM food_entries fe
  WHERE fe.user_id = ${user}
    AND fe.entry_date = ${day}
    AND fe.meal_type_id = ${mealType}
    AND fe.food_id = src.food_id
)
RETURNING id;`;
}

export async function syncOrderToSparkyFitness(cfg, { date, target, dish, dryRun = false } = {}) {
  const sf = cfg.sparkyfitness;
  if (!sf || !sf.enabled) return { status: 'disabled' };
  if (!date || (!target && !dish)) throw new Error('date and target/dish are required');

  const foods = await fetchFoods(cfg);
  const food = matchFood(foods, { target, dish }, cfg.stopwords || []);

  if (!food) {
    return { status: 'no-match', date, target: target || null, dish: dish || null };
  }

  const lastQty = Number(food.last_quantity);
  const servingQty = Number(food.serving_size);
  const quantity = Number.isFinite(lastQty) && lastQty > 0
    ? lastQty
    : (Number.isFinite(servingQty) ? servingQty : null);

  const result = {
    foodId: food.id,
    foodName: food.name,
    variantId: food.variant_id,
    quantity,
    unit: food.serving_unit,
  };

  if (dryRun) return { status: 'would-insert', date, ...result };

  const out = await runSql(cfg, insertSql(cfg, date, food));
  if (!out) return { status: 'already-logged', date, ...result };

  return { status: 'inserted', date, ...result, entryId: out.split('\n')[0].trim() };
}

export async function removeSparkyFitnessOrder(cfg, date) {
  const sf = cfg.sparkyfitness;
  if (!sf || !sf.enabled) return { status: 'disabled' };
  if (!date) throw new Error('date is required');

  const source = sf.source || 'chefbox';
  const sourceId = `${source}-${date}`;
  const sql = `
DELETE FROM food_entries
WHERE user_id = ${sqlStr(sf.userId)}
  AND entry_date = ${sqlStr(date)}
  AND source = ${sqlStr(source)}
  AND source_id = ${sqlStr(sourceId)}
RETURNING id;`;

  const out = await runSql(cfg, sql);
  const ids = out.split('\n').map((s) => s.trim()).filter(Boolean);
  return { status: ids.length ? 'removed' : 'not-found', date, ids };
}
