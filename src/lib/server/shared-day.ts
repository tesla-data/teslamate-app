import type {DayShareSnapshot, SharedRecord} from '../types.ts';

export function sharedDayPage(snapshot: DayShareSnapshot, record: string | null) {
  const {kind,day,positions,drives,charges} = snapshot;
  if ('records' in snapshot) {
    const {markers,summary,records} = snapshot;
    return {snapshot:{kind,day,positions,drives,charges,markers,summary},
      record:record && Object.hasOwn(records,record) ? records[record] : null};
  }

  // Older day snapshots contain telemetry for the shared interval only.
  let detail: SharedRecord | null = null;
  const drive = drives.find(drive => 'drive-' + drive.id === record);
  const charge = charges.find(charge => 'charge-' + charge.id === record);
  if (drive) {
    detail = {kind:'drive',drive,positions:positions.filter(point => point.driveId === drive.id)};
  } else if (charge) {
    detail = {kind:'charge',charge:{...charge,lat:charge.lat ?? null,lon:charge.lon ?? null,
      startRatedRange:null,endRatedRange:null,averageOutsideTemperature:null},
      points:snapshot.chargePoints.filter(point => point.chargeId === charge.id)};
  }
  return {snapshot:{kind,day,positions,drives,charges,markers:[],summary:undefined},record:detail};
}
