import { Router } from 'express';
import { db } from '../config/db.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import {
  displayRateBundle,
  ratesForFacility,
  ratesForMallIds,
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

router.get('/sources', requireAuth, requireAdmin, async (_req, res, next) => {
  try {
    const [rows] = await db.execute(
      `SELECT id, name, source_type AS sourceType, base_url AS baseUrl, notes, is_active AS isActive
       FROM parking_rate_sources ORDER BY name`
    );
    res.json(rows);
  } catch (error) { next(error); }
});

router.post('/', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const parsed = validateRateBody(req.body);
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    const value = parsed.value;
    const [result] = await db.execute(
      `INSERT INTO parking_rates (
        parking_facility_id, source_id, rate_type, day_type, vehicle_type,
        first_hour_amount, subsequent_hour_amount, flat_amount, daily_max_amount,
        currency, rate_description_original, valid_from, valid_until, last_verified_at,
        confidence_status, notes, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        value.parkingFacilityId, value.sourceId, value.rateType, value.dayType, value.vehicleType,
        value.firstHourAmount, value.subsequentHourAmount, value.flatAmount, value.dailyMaxAmount,
        value.currency, value.rateDescriptionOriginal, value.validFrom, value.validUntil, value.lastVerifiedAt,
        value.confidenceStatus, value.notes, value.isActive
      ]
    );
    const rates = await ratesForFacility(value.parkingFacilityId);
    res.status(201).json({ id: result.insertId, rates });
  } catch (error) { next(error); }
});

router.patch('/:id', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) return res.status(400).json({ message: 'Invalid rate id.' });
    const [existing] = await db.execute('SELECT id, parking_facility_id AS facilityId, confidence_status AS confidenceStatus FROM parking_rates WHERE id = ?', [id]);
    if (!existing[0]) return res.status(404).json({ message: 'Rate record not found.' });
    const parsed = validateRateBody({
      parkingFacilityId: req.body.parkingFacilityId ?? existing[0].facilityId,
      sourceId: req.body.sourceId ?? req.body.source_id,
      ...req.body
    });
    if (parsed.error) return res.status(400).json({ message: parsed.error });
    if (!req.body.sourceId && !req.body.source_id) {
      const [row] = await db.execute('SELECT source_id AS sourceId FROM parking_rates WHERE id = ?', [id]);
      parsed.value.sourceId = row[0].sourceId;
    }
    const value = parsed.value;
    const nextConfidence = value.confidenceStatus;
    const existingRank = { verified: 4, reported: 3, unverified: 2, expired: 1 }[existing[0].confidenceStatus] || 0;
    const nextRank = { verified: 4, reported: 3, unverified: 2, expired: 1 }[nextConfidence] || 0;
    if (existingRank > nextRank && req.body.force !== true) {
      return res.status(409).json({ message: 'Refusing to overwrite a higher-confidence rate without force=true.' });
    }
    await db.execute(
      `UPDATE parking_rates SET parking_facility_id = ?, source_id = ?, rate_type = ?, day_type = ?, vehicle_type = ?,
        first_hour_amount = ?, subsequent_hour_amount = ?, flat_amount = ?, daily_max_amount = ?,
        currency = ?, rate_description_original = ?, valid_from = ?, valid_until = ?, last_verified_at = ?,
        confidence_status = ?, notes = ?, is_active = ? WHERE id = ?`,
      [
        value.parkingFacilityId, value.sourceId, value.rateType, value.dayType, value.vehicleType,
        value.firstHourAmount, value.subsequentHourAmount, value.flatAmount, value.dailyMaxAmount,
        value.currency, value.rateDescriptionOriginal, value.validFrom, value.validUntil, value.lastVerifiedAt,
        value.confidenceStatus, value.notes, value.isActive, id
      ]
    );
    res.json({ id, rates: await ratesForFacility(value.parkingFacilityId) });
  } catch (error) { next(error); }
});

router.post('/:id/deactivate', requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const [result] = await db.execute('UPDATE parking_rates SET is_active = 0 WHERE id = ?', [id]);
    if (!result.affectedRows) return res.status(404).json({ message: 'Rate record not found.' });
    res.json({ id, isActive: false });
  } catch (error) { next(error); }
});

export default router;
