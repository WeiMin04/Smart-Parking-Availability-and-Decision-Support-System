import { Router } from 'express';
import { db } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import {
  VERIFICATION_RANK,
  displayRateBundle,
  isValidHttpUrl,
  rateById,
  rateCoverageSummary,
  ratesForAdmin,
  ratesForFacility,
  ratesForMallIds,
  saveRate,
  validateRateBody
} from '../services/parkingRates.js';

const router = Router();

router.get('/', async (req, res, next) => {
  try {
    const facilityId = Number(req.query.facilityId || req.query.parkingFacilityId);
    const mallId = Number(req.query.mallId);
    if (Number.isFinite(facilityId) && facilityId > 0) {
      const rates = await ratesForFacility(facilityId);
      return res.json({
        facilityId,
        ...displayRateBundle({ facilityId, rates, primary: rates[0] || null, legacyRate: null })
      });
    }
    if (Number.isFinite(mallId) && mallId > 0) {
      const map = await ratesForMallIds([mallId]);
      const bundle = map.get(mallId);
      return res.json(displayRateBundle(bundle));
    }
    return res.status(400).json({ message: 'Provide facilityId or mallId.' });
  } catch (error) { next(error); }
});

router.get('/compare', async (req, res, next) => {
  try {
    const raw = String(req.query.mallIds || req.query.ids || '');
    const mallIds = raw.split(',').map((value) => Number(value.trim())).filter((id) => Number.isFinite(id) && id > 0);
    const unique = [...new Set(mallIds)].slice(0, 3);
    if (unique.length < 2) return res.status(400).json({ message: 'Compare requires 2 or 3 mall IDs.' });
    if (mallIds.length > 3) return res.status(400).json({ message: 'You can compare up to 3 car parks.' });
    const map = await ratesForMallIds(unique);
    res.json({
      mallIds: unique,
      ratesByMall: Object.fromEntries(unique.map((id) => [id, displayRateBundle(map.get(id))]))
    });
  } catch (error) { next(error); }
});

router.get('/admin', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    res.json({ rates: await ratesForAdmin(), coverage: await rateCoverageSummary() });
  } catch (error) { next(error); }
});

router.get('/coverage', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    res.json(await rateCoverageSummary());
  } catch (error) { next(error); }
});

router.get('/sources', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const [rows] = await db.execute(
      `SELECT id, name, source_type AS sourceType, base_url AS baseUrl, notes, is_active AS isActive
       FROM parking_rate_sources ORDER BY name`
    );
    res.json(rows);
  } catch (error) { next(error); }
});

router.post('/sources', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const sourceType = String(req.body.sourceType || 'official_website');
    const baseUrl = String(req.body.baseUrl || '').trim() || null;
    const notes = String(req.body.notes || '').trim() || null;
    if (name.length < 3 || name.length > 120) return res.status(400).json({ message: 'Source name must be 3–120 characters.' });
    if (!['official_api', 'official_website', 'directory', 'manual', 'dataset'].includes(sourceType)) {
      return res.status(400).json({ message: 'Unsupported source type.' });
    }
    if (baseUrl && !isValidHttpUrl(baseUrl)) return res.status(400).json({ message: 'Source URL must be an http(s) URL.' });
    if (sourceType.startsWith('official_') && !baseUrl) return res.status(400).json({ message: 'An official source needs its URL.' });
    const [existing] = await db.execute('SELECT id FROM parking_rate_sources WHERE name = ?', [name]);
    if (existing[0]) return res.status(409).json({ message: 'A source with that name already exists.' });
    const [result] = await db.execute(
      'INSERT INTO parking_rate_sources (name, source_type, base_url, notes, is_active) VALUES (?, ?, ?, ?, 1)',
      [name, sourceType, baseUrl, notes]
    );
    res.status(201).json({ id: result.insertId, name, sourceType, baseUrl, notes, isActive: 1 });
  } catch (error) { next(error); }
});

async function sourceUrlFor(sourceId) {
  const [rows] = await db.execute('SELECT base_url AS baseUrl FROM parking_rate_sources WHERE id = ?', [sourceId]);
  return rows[0] ? (rows[0].baseUrl || '') : null;
}

router.post('/', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const sourceUrl = await sourceUrlFor(Number(req.body.sourceId ?? req.body.source_id));
    if (sourceUrl === null) return res.status(400).json({ message: 'A valid rate source is required.' });
    const parsed = validateRateBody(req.body, { sourceUrl });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const [facility] = await db.execute('SELECT id FROM parking_facilities WHERE id = ?', [parsed.value.parkingFacilityId]);
    if (!facility[0]) return res.status(400).json({ message: 'A valid parking facility is required.' });
    const id = await saveRate(parsed.value);
    res.status(201).json({ id, rate: await rateById(id), rates: await ratesForFacility(parsed.value.parkingFacilityId) });
  } catch (error) { next(error); }
});

router.patch('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ message: 'Invalid rate id.' });
    const existing = await rateById(id);
    if (!existing) return res.status(404).json({ message: 'Rate record not found.' });
    const { steps: existingSteps, ...stored } = existing;
    const merged = { ...stored, isActive: existing.isActive, ...req.body };
    const sourceUrl = await sourceUrlFor(Number(merged.sourceId));
    if (sourceUrl === null) return res.status(400).json({ message: 'A valid rate source is required.' });
    const parsed = validateRateBody(merged, { sourceUrl, existingSteps });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const existingRank = VERIFICATION_RANK[existing.verificationStatus] || 0;
    const nextRank = VERIFICATION_RANK[parsed.value.verificationStatus] || 0;
    if (existingRank > nextRank && req.body.force !== true) {
      return res.status(409).json({ message: 'Refusing to downgrade a better-evidenced rate without force=true.' });
    }
    if (existing.ruleCode && parsed.value.rateType === 'other') parsed.value.ruleCode = existing.ruleCode;
    await saveRate(parsed.value, id);
    res.json({ id, rate: await rateById(id), rates: await ratesForFacility(parsed.value.parkingFacilityId) });
  } catch (error) { next(error); }
});

router.post('/:id/deactivate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const existing = await rateById(id);
    if (!existing) return res.status(404).json({ message: 'Rate record not found.' });
    await saveRate({ ...existing, steps: undefined, isActive: 0 }, id);
    res.json({ id, isActive: false });
  } catch (error) { next(error); }
});

export default router;
