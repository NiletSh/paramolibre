const Book = require('../models/book.model');
const ReadingSession = require('../models/reading-session.model');

const PHYSICAL = new Set(['OPTIMO', 'DESGASTE', 'REPARACION']);

/**
 * Devolución física: actualiza el slot del gemelo digital y cierra
 * la sesión de lectura activa. Si el libro solo se está acomodando
 * y no había préstamo abierto, la sesión queda igual.
 */
async function onBookPlaced({ bookId, shelfSlotLocation, rfidOrSensorId }) {
  const fields = {
    shelf_slot_location: String(shelfSlotLocation || 'Modulo-A-Nivel-1').slice(0, 80),
    shelf_presence: 'present'
  };
  if (rfidOrSensorId) {
    fields.rfid_or_sensor_id = String(rfidOrSensorId).slice(0, 64);
  }
  const session = await ReadingSession.closeActiveByBook(bookId);
  await Book.updateDigitalTwin(bookId, fields);
  return { shelf_slot_location: fields.shelf_slot_location, session };
}

/** Retiro / préstamo: abre una ReadingSession EN_CURSO si el libro no tiene otra. */
async function onBookRemoved({ bookId, userId }) {
  if (!bookId) return null;
  const session = userId ? await ReadingSession.openIfNeeded({
    userId: Number(userId),
    bookId: Number(bookId),
    readingMode: 'fisico'
  }) : null;
  await Book.updateDigitalTwin(bookId, { shelf_presence: 'away' });
  return session;
}

function assertPhysical(value) {
  if (value == null || PHYSICAL.has(value)) return value || null;
  const error = new Error('physical_condition debe ser OPTIMO, DESGASTE o REPARACION');
  error.status = 400;
  throw error;
}

module.exports = {
  onBookPlaced,
  onBookRemoved,
  assertPhysical
};
