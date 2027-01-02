import React, { useState, useEffect } from 'react';
import type { AdminOrder } from '../stores/adminStore';

type InvoiceItem = {
  productId?: string;
  slug?: string;
  name: string;
  title?: string;
  hsn?: string;
  quantity: number;
  pricePaise: number;
  image?: string;
};

type ExtendedOrder = AdminOrder & {
  buyerGstin?: string;
  customInvoiceNumber?: string;
  _adminEditable?: boolean;
};

interface Props {
  order?: ExtendedOrder | null;
}

function getAdminTokenFromBrowser(): string {
  try {
    return (
      sessionStorage.getItem('satvastones_admin_token') ||
      localStorage.getItem('satvastones_admin_token') ||
      ''
    );
  } catch {
    return '';
  }
}

function extractBuyerGstin(order: ExtendedOrder): string {
  if (order.buyerGstin) return order.buyerGstin;
  const notes = String((order as any).internalNotes || '');
  const m = notes.match(/buyer_gstin:([A-Z0-9]+)/i);
  return m ? m[1].toUpperCase() : '';
}

function toDateInputValue(raw?: string): string {
  if (!raw) return new Date().toISOString().slice(0, 10);
  const iso = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return new Date().toISOString().slice(0, 10);
  return dt.toISOString().slice(0, 10);
}

export default function GSTInvoiceModal({ order: propOrder }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeOrder, setActiveOrder] = useState<ExtendedOrder | null>(propOrder || null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ msg: string; isError: boolean } | null>(null);

  // Editable draft state
  const [draftInvoiceNo, setDraftInvoiceNo] = useState('');
  const [draftDate, setDraftDate] = useState('');
  const [draftCustomerName, setDraftCustomerName] = useState('');
  const [draftPhone, setDraftPhone] = useState('');
  const [draftEmail, setDraftEmail] = useState('');
  const [draftAddress, setDraftAddress] = useState('');
  const [draftCity, setDraftCity] = useState('');
  const [draftState, setDraftState] = useState('');
  const [draftPincode, setDraftPincode] = useState('');
  const [draftBuyerGstin, setDraftBuyerGstin] = useState('');
  const [draftCourier, setDraftCourier] = useState('');
  const [draftAwb, setDraftAwb] = useState('');
  const [draftPayMethod, setDraftPayMethod] = useState('');
  const [draftPayStatus, setDraftPayStatus] = useState('');
  const [draftShippingRupees, setDraftShippingRupees] = useState('0');
  const [draftDiscountRupees, setDraftDiscountRupees] = useState('0');
  const [draftGiftRupees, setDraftGiftRupees] = useState('0');
  const [draftItems, setDraftItems] = useState<InvoiceItem[]>([]);
  const [draftNotes, setDraftNotes] = useState('');

  const hydrateDraft = (ord: ExtendedOrder) => {
    setDraftInvoiceNo(ord.customInvoiceNumber || `INV-${String(ord.orderNumber || '').replace('SAT-', '')}`);
    setDraftDate(toDateInputValue(ord.createdAt));
    setDraftCustomerName(ord.customerName || '');
    setDraftPhone(ord.phone || '');
    setDraftEmail(ord.email || '');
    setDraftAddress(ord.address || '');
    setDraftCity(ord.city || '');
    setDraftState(ord.state || '');
    setDraftPincode(ord.pincode || '');
    setDraftBuyerGstin(extractBuyerGstin(ord));
    setDraftCourier(ord.courierPartner || '');
    setDraftAwb(ord.trackingNumber || '');
    setDraftPayMethod(ord.paymentMethod || '');
    setDraftPayStatus(String(ord.paymentStatus || 'PAID'));
    setDraftShippingRupees(String(Math.round((Number(ord.shippingPaise) || 0) / 100)));
    setDraftDiscountRupees(String(Math.round((Number(ord.discountPaise) || 0) / 100)));
    const gp = ord.giftPackagingPaise || (ord.giftPackaging ? 2500 : 0);
    setDraftGiftRupees(String(Math.round(gp / 100)));
    setDraftItems(
      (ord.items || []).map((it: any) => ({
        productId: it.productId || 'custom',
        slug: it.slug || '',
        name: it.name || it.title || '',
        title: it.name || it.title || '',
        hsn: String(it.hsn || '7117'),
        quantity: Math.max(1, Number(it.quantity) || 1),
        pricePaise: Math.max(0, Number(it.pricePaise) || 0),
        image: it.image || ''
      }))
    );
    setDraftNotes(String((ord as any).internalNotes || '').replace(/\s*\|?\s*buyer_gstin:[^\s|]*/gi, '').trim());
  };

  useEffect(() => {
    const handleOpen = (e: CustomEvent<ExtendedOrder>) => {
      const incoming = e.detail;
      setActiveOrder(incoming);
      hydrateDraft(incoming);
      const adminAllowed = Boolean(incoming?._adminEditable || getAdminTokenFromBrowser());
      setIsAdmin(adminAllowed);
      setIsEditing(false);
      setFeedback(null);
      setIsOpen(true);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    window.addEventListener('satvastones:open_invoice' as any, handleOpen);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('satvastones:open_invoice' as any, handleOpen);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  if (!isOpen || !activeOrder) return null;

  const formatINR = (paise: number) => {
    const roundedPaise = Math.round(Number(paise) || 0);
    const hasPaise = roundedPaise % 100 !== 0;
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: hasPaise ? 2 : 0,
      maximumFractionDigits: hasPaise ? 2 : 0
    }).format(roundedPaise / 100);
  };

  const applyDraftToLocalOrder = (): ExtendedOrder => {
    const cleanItems = draftItems
      .map((it) => ({
        ...it,
        name: String(it.name || '').trim(),
        title: String(it.name || '').trim(),
        hsn: String(it.hsn || '7117').replace(/[^0-9]/g, '').slice(0, 8) || '7117',
        quantity: Math.max(1, Math.round(Number(it.quantity) || 1)),
        pricePaise: Math.max(0, Math.round(Number(it.pricePaise) || 0))
      }))
      .filter((it) => it.name);

    const subtotalPaise = cleanItems.reduce((sum, it) => sum + it.pricePaise * it.quantity, 0);
    const shippingPaise = Math.max(0, Math.round((Number(draftShippingRupees) || 0) * 100));
    const discountPaise = Math.max(0, Math.round((Number(draftDiscountRupees) || 0) * 100));
    const giftPackagingPaise = Math.max(0, Math.round((Number(draftGiftRupees) || 0) * 100));
    const totalPaise = Math.max(0, subtotalPaise + shippingPaise + giftPackagingPaise - discountPaise);

    return {
      ...activeOrder,
      customInvoiceNumber: draftInvoiceNo.trim(),
      createdAt: draftDate ? `${draftDate}T06:00:00Z` : activeOrder.createdAt,
      customerName: draftCustomerName.trim(),
      phone: draftPhone.trim(),
      email: draftEmail.trim(),
      address: draftAddress.trim(),
      city: draftCity.trim(),
      state: draftState.trim(),
      pincode: draftPincode.trim(),
      buyerGstin: draftBuyerGstin.trim().toUpperCase(),
      courierPartner: draftCourier.trim(),
      trackingNumber: draftAwb.trim() || undefined,
      paymentMethod: draftPayMethod.trim(),
      paymentStatus: draftPayStatus as any,
      items: cleanItems as any,
      subtotalPaise,
      shippingPaise,
      discountPaise,
      giftPackagingPaise,
      giftPackaging: giftPackagingPaise > 0,
      totalPaise,
      internalNotes: draftNotes.trim()
    } as any;
  };

  const handleSaveToDb = async () => {
    const token = getAdminTokenFromBrowser();
    const updated = applyDraftToLocalOrder();
    if (!updated.items || updated.items.length === 0) {
      setFeedback({ msg: 'Add at least one item before saving.', isError: true });
      return;
    }
    if (!token) {
      setActiveOrder(updated);
      setIsEditing(false);
      setFeedback({ msg: 'Preview updated (sign in as admin to persist to database).', isError: false });
      return;
    }

    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/orders', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        credentials: 'include',
        body: JSON.stringify({
          action: 'admin_update_invoice',
          originalOrderNumber: activeOrder.orderNumber,
          orderNumber: activeOrder.orderNumber,
          createdAt: updated.createdAt,
          customerName: updated.customerName,
          phone: updated.phone,
          email: updated.email,
          address: updated.address,
          city: updated.city,
          state: updated.state,
          pincode: updated.pincode,
          buyerGstin: updated.buyerGstin || '',
          courierPartner: updated.courierPartner || '',
          trackingNumber: updated.trackingNumber || '',
          paymentMethod: updated.paymentMethod,
          paymentStatus: updated.paymentStatus,
          fulfillmentStatus: updated.fulfillmentStatus,
          items: updated.items,
          shippingPaise: updated.shippingPaise,
          discountPaise: updated.discountPaise,
          giftPackagingPaise: updated.giftPackagingPaise || 0,
          internalNotes: draftNotes.trim()
        })
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        setFeedback({ msg: data?.error || 'Could not save invoice changes.', isError: true });
        return;
      }
      const savedOrder: ExtendedOrder = {
        ...data.order,
        customInvoiceNumber: draftInvoiceNo.trim(),
        buyerGstin: updated.buyerGstin,
        _adminEditable: true
      };
      setActiveOrder(savedOrder);
      hydrateDraft(savedOrder);
      setIsEditing(false);
      setFeedback({ msg: 'Invoice changes saved to database.', isError: false });
      window.dispatchEvent(new CustomEvent('satvastones:invoice_saved', { detail: savedOrder }));
    } catch {
      setFeedback({ msg: 'Network error while saving invoice.', isError: true });
    } finally {
      setSaving(false);
    }
  };

  const handleApplyAndPreview = () => {
    const updated = applyDraftToLocalOrder();
    setActiveOrder(updated);
    setIsEditing(false);
    setFeedback({ msg: 'Changes applied to preview (not saved to DB).', isError: false });
  };

  const invoiceNumber = activeOrder.customInvoiceNumber || `INV-${String(activeOrder.orderNumber || '').replace('SAT-', '')}`;
  const rawCreatedAt = String(activeOrder.createdAt || '');
  const normalizedCreatedAt = rawCreatedAt
    ? rawCreatedAt.includes('T')
      ? rawCreatedAt
      : `${rawCreatedAt.replace(' ', 'T')}Z`
    : '';
  const invoiceDate = new Date(normalizedCreatedAt || Date.now()).toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  const displayBuyerGstin = extractBuyerGstin(activeOrder);
  const isInterstate = String(activeOrder.state || '').trim().toLowerCase() !== 'gujarat';
  const subtotalPaise = Number(activeOrder.subtotalPaise) || (activeOrder.items || []).reduce((s: number, it: any) => s + (Number(it.pricePaise) || 0) * (Number(it.quantity) || 1), 0);
  const taxableValue = Math.round(subtotalPaise / 1.03);
  const gstAmount = subtotalPaise - taxableValue;
  const cgstAmount = isInterstate ? 0 : Math.round(gstAmount / 2);
  const sgstAmount = isInterstate ? 0 : gstAmount - cgstAmount;
  const igstAmount = isInterstate ? gstAmount : 0;
  const giftPackagingPaise = activeOrder.giftPackagingPaise || (activeOrder.giftPackaging ? 2500 : 0);

  return (
    <div
      data-lenis-prevent
      className="fixed inset-0 z-[999999] overflow-y-auto overscroll-contain bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 print:p-0 print:bg-white"
      onClick={(e) => {
        if (e.target === e.currentTarget) setIsOpen(false);
      }}
    >
      <div className="bg-white w-full max-w-3xl shadow-2xl border border-[#d8d0c4] flex flex-col h-[94vh] max-h-[94vh] overflow-hidden relative print:border-none print:shadow-none print:w-full print:max-w-none print:max-h-none print:h-auto">

        {/* Sticky Top Control Bar */}
        <div className="sticky top-0 z-30 px-4 py-3 sm:px-6 sm:py-3.5 bg-white border-b border-[#e5ded3] flex flex-wrap items-center justify-between gap-2 shadow-xs print:hidden shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] uppercase tracking-[0.14em] font-semibold text-[#14110f]">GST tax invoice</span>
            <span className="hidden sm:inline-block text-[9px] uppercase tracking-[0.1em] text-[#2f7d5a] bg-[#f0f7f2] px-2 py-0.5 border border-[#cfe3d6]">
              Valid tax document
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  if (!isEditing) hydrateDraft(activeOrder);
                  setIsEditing(!isEditing);
                  setFeedback(null);
                }}
                className={`border px-3 py-2 text-[9px] uppercase tracking-[0.14em] font-semibold transition-colors cursor-pointer ${
                  isEditing
                    ? 'border-[#8d3f3d] bg-[#8d3f3d] text-white'
                    : 'border-[#d8d0c4] bg-[#faf8f5] text-[#14110f] hover:border-[#14110f]'
                }`}
              >
                {isEditing ? 'Cancel Edit' : 'Edit Invoice'}
              </button>
            )}

            {!isEditing && (
              <button
                type="button"
                onClick={() => window.print()}
                className="bg-[#14110f] hover:bg-[#8d3f3d] text-[#f6f1e8] px-3.5 py-2 text-[9px] uppercase tracking-[0.14em] transition-colors flex items-center gap-1.5 cursor-pointer"
                title="Print Invoice"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0110.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0l.229 2.523a1.125 1.125 0 01-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0021 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 00-1.913-.247M6.34 18H5.25A2.25 2.25 0 013 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 011.913-.247m10.5 0a48.536 48.536 0 00-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5zm-3 0h.008v.008H15V10.5z" />
                </svg>
                <span>Print / PDF</span>
              </button>
            )}

            <button
              id="invoice-top-close-btn"
              type="button"
              onClick={() => setIsOpen(false)}
              className="border border-[#14110f] hover:bg-[#14110f] hover:text-[#f6f1e8] text-[#14110f] px-3.5 py-2 text-[9px] uppercase tracking-[0.14em] transition-colors flex items-center gap-1.5 cursor-pointer"
              title="Close Invoice (Esc)"
              aria-label="Close Invoice"
            >
              <span>Close (Esc)</span>
            </button>
          </div>
        </div>

        {feedback && (
          <div className={`px-6 py-2 text-[11px] font-medium print:hidden ${feedback.isError ? 'bg-red-50 text-red-700 border-b border-red-200' : 'bg-emerald-50 text-emerald-800 border-b border-emerald-200'}`}>
            {feedback.msg}
          </div>
        )}

        {/* EDIT MODE FORM */}
        {isEditing ? (
          <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-4 text-xs bg-[#faf8f5]">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-gray-600 mb-1">Invoice Number</label>
                <input value={draftInvoiceNo} onChange={(e) => setDraftInvoiceNo(e.target.value)} className="w-full bg-white border border-gray-300 px-3 py-2 rounded text-xs font-mono" />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-gray-600 mb-1">Date of Issue</label>
                <input type="date" value={draftDate} onChange={(e) => setDraftDate(e.target.value)} className="w-full bg-white border border-gray-300 px-3 py-2 rounded text-xs" />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-gray-600 mb-1">Buyer GSTIN (optional)</label>
                <input value={draftBuyerGstin} onChange={(e) => setDraftBuyerGstin(e.target.value.toUpperCase())} placeholder="24AAAAA0000A1Z5" className="w-full bg-white border border-gray-300 px-3 py-2 rounded text-xs font-mono uppercase" />
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-lg p-3.5 space-y-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Customer / Billing Details</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <input value={draftCustomerName} onChange={(e) => setDraftCustomerName(e.target.value)} placeholder="Customer Name" className="bg-gray-50 border border-gray-300 px-3 py-2 rounded text-xs" />
                <input value={draftPhone} onChange={(e) => setDraftPhone(e.target.value)} placeholder="Phone" className="bg-gray-50 border border-gray-300 px-3 py-2 rounded text-xs font-mono" />
                <input value={draftEmail} onChange={(e) => setDraftEmail(e.target.value)} placeholder="Email" className="bg-gray-50 border border-gray-300 px-3 py-2 rounded text-xs" />
              </div>
              <input value={draftAddress} onChange={(e) => setDraftAddress(e.target.value)} placeholder="Full Address" className="w-full bg-gray-50 border border-gray-300 px-3 py-2 rounded text-xs" />
              <div className="grid grid-cols-3 gap-2.5">
                <input value={draftCity} onChange={(e) => setDraftCity(e.target.value)} placeholder="City" className="bg-gray-50 border border-gray-300 px-3 py-2 rounded text-xs" />
                <input value={draftState} onChange={(e) => setDraftState(e.target.value)} placeholder="State (Gujarat = CGST+SGST)" className="bg-gray-50 border border-gray-300 px-3 py-2 rounded text-xs" />
                <input value={draftPincode} onChange={(e) => setDraftPincode(e.target.value)} placeholder="PIN Code" className="bg-gray-50 border border-gray-300 px-3 py-2 rounded text-xs font-mono" />
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-lg p-3.5 space-y-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Payment &amp; Shipping Details</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <input value={draftCourier} onChange={(e) => setDraftCourier(e.target.value)} placeholder="Courier Partner" className="bg-gray-50 border border-gray-300 px-3 py-2 rounded text-xs" />
                <input value={draftAwb} onChange={(e) => setDraftAwb(e.target.value)} placeholder="AWB / Tracking ID" className="bg-gray-50 border border-gray-300 px-3 py-2 rounded text-xs font-mono" />
                <input value={draftPayMethod} onChange={(e) => setDraftPayMethod(e.target.value)} placeholder="Payment Mode" className="bg-gray-50 border border-gray-300 px-3 py-2 rounded text-xs" />
                <select value={draftPayStatus} onChange={(e) => setDraftPayStatus(e.target.value)} className="bg-gray-50 border border-gray-300 px-3 py-2 rounded text-xs">
                  <option value="PAID">PAID</option>
                  <option value="PENDING_ON_DELIVERY">COD DUE</option>
                  <option value="PENDING_PAYMENT">PENDING</option>
                  <option value="REFUNDED">REFUNDED</option>
                </select>
              </div>
            </div>

            <div className="bg-white border border-gray-200 rounded-lg p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-[10px] font-bold uppercase tracking-wider text-gray-500">Line Items</p>
                <button
                  type="button"
                  onClick={() => setDraftItems((prev) => [...prev, { name: '', hsn: '7117', quantity: 1, pricePaise: 0 }])}
                  className="text-[11px] font-bold text-[#8d3f3d] hover:underline cursor-pointer"
                >
                  + Add Row
                </button>
              </div>
              {draftItems.map((it, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <input
                    value={it.name}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraftItems((prev) => prev.map((r, i) => (i === idx ? { ...r, name: val, title: val } : r)));
                    }}
                    placeholder="Item description"
                    className="col-span-5 bg-gray-50 border border-gray-300 px-2.5 py-1.5 rounded text-xs"
                  />
                  <input
                    value={it.hsn || '7117'}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraftItems((prev) => prev.map((r, i) => (i === idx ? { ...r, hsn: val } : r)));
                    }}
                    placeholder="HSN"
                    className="col-span-2 bg-gray-50 border border-gray-300 px-2 py-1.5 rounded text-xs font-mono"
                  />
                  <input
                    type="number"
                    min={1}
                    value={it.quantity}
                    onChange={(e) => {
                      const val = Math.max(1, Number(e.target.value) || 1);
                      setDraftItems((prev) => prev.map((r, i) => (i === idx ? { ...r, quantity: val } : r)));
                    }}
                    className="col-span-2 bg-gray-50 border border-gray-300 px-2 py-1.5 rounded text-xs text-center"
                  />
                  <input
                    type="number"
                    min={0}
                    value={Math.round((Number(it.pricePaise) || 0) / 100)}
                    onChange={(e) => {
                      const val = Math.max(0, Math.round((Number(e.target.value) || 0) * 100));
                      setDraftItems((prev) => prev.map((r, i) => (i === idx ? { ...r, pricePaise: val } : r)));
                    }}
                    placeholder="₹"
                    className="col-span-2 bg-gray-50 border border-gray-300 px-2 py-1.5 rounded text-xs text-right"
                  />
                  <button
                    type="button"
                    onClick={() => setDraftItems((prev) => (prev.length > 1 ? prev.filter((_, i) => i !== idx) : prev))}
                    className="col-span-1 text-gray-400 hover:text-red-600 text-base cursor-pointer"
                    title="Remove row"
                  >
                    ×
                  </button>
                </div>
              ))}
              <div className="grid grid-cols-3 gap-2.5 pt-2 border-t border-gray-100">
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 mb-1">Shipping (₹)</label>
                  <input type="number" min={0} value={draftShippingRupees} onChange={(e) => setDraftShippingRupees(e.target.value)} className="w-full bg-gray-50 border border-gray-300 px-2.5 py-1.5 rounded text-xs" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 mb-1">Discount (₹)</label>
                  <input type="number" min={0} value={draftDiscountRupees} onChange={(e) => setDraftDiscountRupees(e.target.value)} className="w-full bg-gray-50 border border-gray-300 px-2.5 py-1.5 rounded text-xs" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-gray-500 mb-1">Gift Wrap (₹)</label>
                  <input type="number" min={0} value={draftGiftRupees} onChange={(e) => setDraftGiftRupees(e.target.value)} className="w-full bg-gray-50 border border-gray-300 px-2.5 py-1.5 rounded text-xs" />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-gray-600 mb-1">Internal / Invoice Notes</label>
              <input value={draftNotes} onChange={(e) => setDraftNotes(e.target.value)} placeholder="Optional payment reference or note" className="w-full bg-white border border-gray-300 px-3 py-2 rounded text-xs" />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-gray-200">
              <button type="button" onClick={handleApplyAndPreview} className="border border-[#14110f] bg-white hover:bg-gray-100 text-[#14110f] px-4 py-2 text-[10px] uppercase tracking-wider font-bold cursor-pointer">
                Preview Only
              </button>
              <button type="button" disabled={saving} onClick={handleSaveToDb} className="bg-[#14110f] hover:bg-[#8d3f3d] disabled:opacity-60 text-white px-5 py-2 text-[10px] uppercase tracking-wider font-bold cursor-pointer">
                {saving ? 'Saving...' : 'Save to DB & Preview'}
              </button>
            </div>
          </div>
        ) : (
          /* Scrollable Printable Invoice Canvas */
          <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-10 space-y-6 text-xs text-gray-800 bg-white" id="printable-tax-invoice">

            {/* Header & Seller Provenance (Equal Invoice Branding per E-Commerce Amendment Rules 2026) */}
            <div className="flex flex-col sm:flex-row justify-between items-start pb-6 border-b-2 border-gray-900 gap-4">
              <div className="space-y-0.5">
                <img
                  src="/satvastones-logo.png"
                  alt="Satvastones"
                  className="h-8 w-auto object-contain mb-2"
                />
                <p className="text-[15px] font-bold leading-snug text-gray-900">
                  Platform / Storefront: SATVASTONES JEWELLERY
                </p>
                <p className="text-[15px] font-bold leading-snug text-gray-900">
                  Seller Legal Name: ANIRUDH A VERMA (SOLE PROPRIETORSHIP)
                </p>
                <p className="text-[11px] text-gray-600 pt-1">Chala, Vapi, Valsad District, Gujarat - 396191</p>
                <p className="text-[11px] text-gray-600">GSTIN: <strong className="font-code">24DDAPV4074H1ZF</strong> • State Code: 24 (Gujarat)</p>
                <p className="text-[11px] text-gray-600">Email: support@satvastones.in • Helpline: +91 90167 03180</p>
              </div>

              <div className="sm:text-right space-y-1">
                <span className="inline-block bg-black text-white text-[10px] font-bold uppercase px-3 py-1 rounded tracking-wider">
                  ORIGINAL FOR RECIPIENT
                </span>
                <h2 className="text-xl font-extrabold text-gray-900 tracking-tight pt-1">TAX INVOICE</h2>
                <p className="font-bold text-gray-900">Invoice No: {invoiceNumber}</p>
                <p className="text-gray-600">Date of Issue: {invoiceDate}</p>
                <p className="text-gray-600">Order Ref: <strong>{activeOrder.orderNumber}</strong></p>
                <p className="text-gray-600">Fulfillment: <strong>Chala Workshop, Vapi (396191)</strong></p>
              </div>
            </div>

            {/* Billing & Shipping Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-gray-50 p-4 rounded-xl border border-gray-200">
              <div className="space-y-1">
                <h3 className="font-bold text-gray-900 uppercase tracking-wider text-[10px]">Billed &amp; Shipped To:</h3>
                <p className="font-bold text-sm text-gray-900">{activeOrder.customerName}</p>
                {activeOrder.address && <p className="text-gray-600">{activeOrder.address}</p>}
                {(activeOrder.city || activeOrder.state || activeOrder.pincode) && (
                  <p className="text-gray-600">
                    {[activeOrder.city, activeOrder.state].filter(Boolean).join(', ')}
                    {activeOrder.pincode ? ` - ${activeOrder.pincode}` : ''}
                  </p>
                )}
                {activeOrder.phone && <p className="text-gray-600">Phone: {activeOrder.phone}</p>}
                {activeOrder.email && <p className="text-gray-600">Email: {activeOrder.email}</p>}
                {displayBuyerGstin && <p className="text-gray-700 font-semibold">Buyer GSTIN: {displayBuyerGstin}</p>}
              </div>

              <div className="space-y-1 sm:text-right">
                <h3 className="font-bold text-gray-900 uppercase tracking-wider text-[10px]">Logistics &amp; Dispatch Details:</h3>
                <p className="text-gray-600">Courier Partner: <strong>{activeOrder.courierPartner || 'Pending dispatch'}</strong></p>
                <p className="text-gray-600">Airway Bill (AWB): <strong>{activeOrder.trackingNumber || 'Pending'}</strong></p>
                <p className="text-gray-600">Place of Supply: <strong>{activeOrder.state || 'Gujarat'}</strong></p>
                <p className="text-gray-600">Payment Mode: <strong>{activeOrder.paymentMethod}</strong></p>
                <p className="text-gray-600">Status: <span className="font-bold text-emerald-700">{activeOrder.paymentStatus}</span></p>
              </div>
            </div>

            {/* Line Items Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border border-gray-200">
                <thead className="bg-gray-100 text-gray-900 font-bold border-b border-gray-200 text-[11px]">
                  <tr>
                    <th className="p-2.5">#</th>
                    <th className="p-2.5">Item Description</th>
                    <th className="p-2.5">HSN Code</th>
                    <th className="p-2.5 text-center">Qty</th>
                    <th className="p-2.5 text-right">Taxable Value</th>
                    <th className="p-2.5 text-right">GST Rate</th>
                    <th className="p-2.5 text-right">Total (INR)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 text-[11px]">
                  {(activeOrder.items || []).map((item: any, idx: number) => (
                    <tr key={idx}>
                      <td className="p-2.5 text-gray-500">{idx + 1}</td>
                      <td className="p-2.5 font-medium text-gray-900">
                        {item.name || item.title}
                        <span className="block text-[10px] text-gray-500 font-normal">Fashion Jewellery</span>
                      </td>
                      <td className="p-2.5 text-gray-600">{item.hsn || '7117'}</td>
                      <td className="p-2.5 text-center font-bold">{item.quantity}</td>
                      <td className="p-2.5 text-right text-gray-600">
                        {formatINR(Math.round(((item.pricePaise || 0) * (item.quantity || 1)) / 1.03))}
                      </td>
                      <td className="p-2.5 text-right text-gray-600">3%</td>
                      <td className="p-2.5 text-right font-bold text-gray-900">
                        {formatINR((item.pricePaise || 0) * (item.quantity || 1))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Calculation & Tax Breakdown */}
            <div className="flex flex-col sm:flex-row justify-between items-start pt-2 gap-4">
              <div className="text-[11px] text-gray-600 space-y-1 max-w-sm">
                <p className="font-bold text-gray-900 uppercase tracking-wider text-[10px]">Statutory Declarations:</p>
                <p>• Country of Origin: India (100% India-sourced &amp; packed; no imported goods).</p>
                <p>• Expiry / Best Before: Not Applicable (Non-perishable fashion jewellery).</p>
                <p>• 7-day size exchange on unused rings/bangles; 48h transit damage replacement requires continuous 360° unboxing video proof. No cash refund on dispatched goods.</p>
                <p>• Imitation fashion jewellery under HSN 7117. No material, colour, or shine guarantee.</p>
              </div>

              <div className="w-full sm:w-72 space-y-1.5 text-right text-[11px] bg-gray-50 p-4 rounded-xl border border-gray-200">
                <div className="flex justify-between">
                  <span>Taxable Value:</span>
                  <span>{formatINR(taxableValue)}</span>
                </div>
                {isInterstate ? (
                  <div className="flex justify-between">
                    <span>IGST (3%):</span>
                    <span>{formatINR(igstAmount)}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span>CGST (1.5%):</span>
                      <span>{formatINR(cgstAmount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>SGST (1.5%):</span>
                      <span>{formatINR(sgstAmount)}</span>
                    </div>
                  </>
                )}
                {activeOrder.discountPaise > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount:</span>
                    <span>− {formatINR(activeOrder.discountPaise)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Shipping:</span>
                  <span className="font-bold text-emerald-700">
                    {activeOrder.shippingPaise === 0 ? 'FREE' : formatINR(activeOrder.shippingPaise)}
                  </span>
                </div>
                {giftPackagingPaise > 0 && (
                  <div className="flex justify-between">
                    <span>Gift Packaging:</span>
                    <span>{formatINR(giftPackagingPaise)}</span>
                  </div>
                )}
                <div className="flex justify-between text-base font-extrabold text-gray-900 pt-2 border-t-2 border-gray-900">
                  <span>Total Amount:</span>
                  <span className="text-[#8d3f3d]">{formatINR(activeOrder.totalPaise)}</span>
                </div>
              </div>
            </div>

            {/* Authorised Seal & Signatory */}
            <div className="pt-6 border-t border-gray-200 flex justify-between items-end">
              <div className="text-[10px] text-gray-500">
                <p>Generated automatically via SatvaStones Billing Engine.</p>
                <p>This is a computer generated invoice and does not require a physical signature.</p>
              </div>

              <div className="text-center space-y-1">
                <div className="w-32 h-12 border border-dashed border-gray-300 rounded flex items-center justify-center text-[10px] text-gray-400 mx-auto">
                  [Digital Verified Seal]
                </div>
                <p className="font-bold text-[11px] text-gray-900">For SATVASTONES JEWELLERY</p>
                <p className="text-[10px] text-gray-500">Authorized Signatory (Anirudh A Verma)</p>
              </div>
            </div>

            <div className="pt-4 text-center print:hidden border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="border border-[#14110f] hover:bg-[#14110f] hover:text-[#f6f1e8] text-[#14110f] px-6 py-2 text-[9px] uppercase tracking-[0.14em] transition-colors cursor-pointer"
              >
                Close invoice
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
