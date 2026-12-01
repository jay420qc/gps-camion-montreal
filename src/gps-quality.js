export const gpsAccuracyStatus = (accuracy) => {
  if (!Number.isFinite(accuracy) || accuracy < 0) return { quality: 'unknown', meters: null };
  const meters = Math.round(accuracy);
  return {
    quality: meters <= 10 ? 'good' : meters <= 30 ? 'fair' : 'weak',
    meters,
  };
};
