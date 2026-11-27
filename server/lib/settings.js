import { prisma } from '../db.js'

const cache = new Map()
let cachedAt = 0
const CACHE_MS = 15_000

const parseValue = (setting) => {
  if (setting.valueType === 'number') return Number(setting.settingValue)
  if (setting.valueType === 'boolean') return setting.settingValue === 'true'
  if (setting.valueType === 'json') {
    try { return JSON.parse(setting.settingValue) } catch { return null }
  }
  return setting.settingValue
}

export const loadSettings = async ({ force = false } = {}) => {
  if (!force && Date.now() - cachedAt < CACHE_MS && cache.size) return cache
  const rows = await prisma.appSetting.findMany()
  cache.clear()
  rows.forEach((row) => cache.set(row.settingKey, parseValue(row)))
  cachedAt = Date.now()
  return cache
}

export const getSetting = async (key, fallback = null) => {
  const settings = await loadSettings()
  return settings.has(key) ? settings.get(key) : fallback
}

export const getNumberSetting = async (key, fallback = 0) => {
  const value = await getSetting(key, fallback)
  const num = Number(value)
  return Number.isFinite(num) ? num : fallback
}

export const invalidateSettings = () => { cachedAt = 0 }

export const settingsObject = async () => Object.fromEntries((await loadSettings({ force: true })).entries())
