export interface DeliveryEstimate {
  valid: boolean;
  pincode: string;
  etaRangeText: string;
  dateLabel: string;
  regionLabel: string;
}

function addBusinessDays(start: Date, businessDays: number): Date {
  const result = new Date(start.getTime());
  let remaining = Math.max(0, Math.round(businessDays));
  while (remaining > 0) {
    result.setDate(result.getDate() + 1);
    if (result.getDay() !== 0) {
      remaining -= 1;
    }
  }
  return result;
}

export function estimateDeliveryForPincode(rawPin: string, now = new Date()): DeliveryEstimate {
  const pincode = String(rawPin || '').replace(/\D/g, '').slice(0, 6);
  if (pincode.length !== 6 || pincode.startsWith('0')) {
    return {
      valid: false,
      pincode,
      etaRangeText: '',
      dateLabel: '',
      regionLabel: ''
    };
  }

  let minDays = 3;
  let maxDays = 5;
  let regionLabel = 'across India';

  if (/^396/.test(pincode)) {
    minDays = 1;
    maxDays = 2;
    regionLabel = 'local Vapi, Daman & Valsad dispatch';
  } else if (/^(36|37|38|39)/.test(pincode)) {
    minDays = 1;
    maxDays = 2;
    regionLabel = 'across Gujarat';
  } else if (/^(110|400|401|411|500|560|600|700)/.test(pincode)) {
    minDays = 2;
    maxDays = 3;
    regionLabel = 'metro air express';
  }

  // Add 1 dispatch day if past 4 PM local cutoff
  const dispatchShift = now.getHours() >= 16 ? 1 : 0;
  const estDate = addBusinessDays(now, maxDays + dispatchShift);
  const dateLabel = new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  }).format(estDate);

  return {
    valid: true,
    pincode,
    etaRangeText: `${minDays}–${maxDays} business days`,
    dateLabel,
    regionLabel
  };
}
