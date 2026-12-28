import React, { useState, useEffect } from 'react';
import {
  getReviewsForProduct,
  submitCustomerReview,
  syncReviewsFromCloudflare,
  type CustomerReview
} from '../stores/reviewStore';

interface ProductReviewsProps {
  productId: string;
  productName: string;
  averageRating: number;
  totalReviewCount: number;
  initialReviews?: CustomerReview[];
}

const INPUT_CLASS =
  'block w-full rounded-lg border border-[#d8d8d8] bg-white px-3.5 py-2.5 text-[13px] leading-relaxed text-[#121212] outline-none transition-colors placeholder:text-[#8c8c8c] focus:border-[#121212]';

const LABEL_CLASS =
  'mb-1.5 block text-[11px] font-medium uppercase tracking-[0.1em] text-[#555555]';

function Stars({ rating, size = 'sm' }: { rating: number; size?: 'sm' | 'md' }) {
  const dim = size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5';
  return (
    <div className="flex items-center gap-[3px] text-[#121212]" aria-hidden="true">
      {Array.from({ length: 5 }).map((_, i) => (
        <svg
          key={i}
          className={`${dim} ${i < rating ? 'fill-current' : 'fill-[#e2e2e2]'}`}
          viewBox="0 0 20 20"
        >
          <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
        </svg>
      ))}
    </div>
  );
}

export default function ProductReviews({
  productId,
  productName,
  averageRating,
  totalReviewCount,
  initialReviews = []
}: ProductReviewsProps) {
  const [reviews, setReviews] = useState<CustomerReview[]>(initialReviews);
  const [resolvedProductId, setResolvedProductId] = useState(productId);
  const [resolvedProductName, setResolvedProductName] = useState(productName);
  const [isWriting, setIsWriting] = useState(false);
  const [selectedRating, setSelectedRating] = useState(5);
  const [hoverRating, setHoverRating] = useState(0);

  // Form state
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [orderNumber, setOrderNumber] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoProcessing, setPhotoProcessing] = useState(false);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [formError, setFormError] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | '5star' | 'photos'>('all');
  const [lightboxPhoto, setLightboxPhoto] = useState<{ url: string; author: string; title: string } | null>(null);

  useEffect(() => {
    const addBtn = document.getElementById('pdp-add-to-cart');
    const liveId = addBtn?.dataset.productId || productId;
    const liveName = addBtn?.dataset.productName || productName;
    if (liveId !== resolvedProductId) setResolvedProductId(liveId);
    if (liveName !== resolvedProductName) setResolvedProductName(liveName);

    const cached = getReviewsForProduct(liveId);
    if (cached.length > 0) setReviews(cached);

    // Support 1-click WhatsApp post-delivery review links: ?review=1&name=Priya&city=Surat#reviews
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get('review') === '1' || window.location.hash === '#write-review') {
        setIsWriting(true);
        const preName = params.get('name');
        const preCity = params.get('city');
        const preOrder = params.get('order');
        if (preName) setName(preName.slice(0, 60));
        if (preCity) setCity(preCity.slice(0, 60));
        if (preOrder) setOrderNumber(preOrder.slice(0, 40));
        setTimeout(() => {
          document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    } catch {
      /* ignore URL parsing edge cases */
    }

    // Real-time sync from Cloudflare D1
    syncReviewsFromCloudflare(liveId).then((fetched) => {
      if (Array.isArray(fetched)) {
        setReviews(fetched.filter((r) => !r.productId || r.productId === liveId));
      }
    });

    const handleNewReview = () => {
      setReviews(getReviewsForProduct(liveId));
    };

    window.addEventListener('satvastones:review_added', handleNewReview);
    window.addEventListener('satvastones:reviews_synced', handleNewReview);
    return () => {
      window.removeEventListener('satvastones:review_added', handleNewReview);
      window.removeEventListener('satvastones:reviews_synced', handleNewReview);
    };
  }, [productId, productName]);

  useEffect(() => {
    if (!lightboxPhoto) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxPhoto(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxPhoto]);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) {
      setFormError('Please select a JPG, PNG, or WebP photo.');
      return;
    }
    setFormError('');
    setPhotoProcessing(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read file'));
        reader.onload = () => {
          const img = new Image();
          img.onerror = () => reject(new Error('Invalid image file'));
          img.onload = () => {
            const maxW = 720;
            const scale = img.width > maxW ? maxW / img.width : 1;
            const w = Math.max(1, Math.round(img.width * scale));
            const h = Math.max(1, Math.round(img.height * scale));
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return reject(new Error('Canvas unavailable'));
            ctx.drawImage(img, 0, 0, w, h);
            let encoded = canvas.toDataURL('image/jpeg', 0.78);
            if (encoded.length > 140000) {
              encoded = canvas.toDataURL('image/jpeg', 0.58);
            }
            if (encoded.length > 155000) {
              return reject(new Error('Photo is too large after compression. Please pick a smaller photo.'));
            }
            resolve(encoded);
          };
          img.src = String(reader.result || '');
        };
        reader.readAsDataURL(file);
      });
      setPhotoUrl(dataUrl);
    } catch (err: any) {
      setFormError(err?.message || 'Could not process your photo. Please try another image.');
    } finally {
      setPhotoProcessing(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (name.trim().length < 2) {
      setFormError('Please enter your name (at least 2 characters).');
      return;
    }
    if (content.trim().length < 10) {
      setFormError('Please write at least a short sentence (10+ characters) about your piece.');
      return;
    }

    submitCustomerReview({
      productId: resolvedProductId,
      productName: resolvedProductName,
      authorName: name.trim(),
      city: city.trim() || 'India',
      orderNumber: orderNumber.trim().toUpperCase() || undefined,
      rating: selectedRating,
      title: title.trim() || (selectedRating >= 4 ? 'Loved wearing this daily' : 'Honest review'),
      content: content.trim(),
      photoUrl: photoUrl || undefined,
      // Badges are earned through a delivered order match on the server, never by self-declaration.
      verifiedBuyer: false
    });

    setIsSubmitted(true);
    setName('');
    setCity('');
    setOrderNumber('');
    setTitle('');
    setContent('');
    setPhotoUrl('');
    setTimeout(() => {
      setIsWriting(false);
      setIsSubmitted(false);
    }, 2500);
  };

  const photoReviews = reviews.filter((r) => Boolean(r.photoUrl));
  const displayedReviews =
    filterMode === '5star'
      ? reviews.filter((r) => r.rating === 5)
      : filterMode === 'photos'
        ? photoReviews
        : reviews;

  const reviewCount = reviews.length > 0 ? Math.max(totalReviewCount, reviews.length) : totalReviewCount;
  const computedLiveAvg =
    reviews.length > 0
      ? reviews.reduce((sum, r) => sum + (Number(r.rating) || 0), 0) / reviews.length
      : 0;
  const score = computedLiveAvg > 0 ? computedLiveAvg : averageRating > 0 ? averageRating : 0;
  const scoreLabel = reviewCount > 0 && score > 0 ? score.toFixed(1) : 'New';

  return (
    <section
      className="mt-14 border-t border-[#e6e6e6] pt-12 sm:mt-16 sm:pt-14"
      aria-labelledby="product-reviews-title"
    >
      <div className="grid gap-10 lg:grid-cols-12 lg:gap-14">
        {/* Summary rail */}
        <div className="lg:col-span-4 lg:sticky lg:top-24 lg:self-start">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4a090c]">Customer Reviews</p>
          <h2
            id="product-reviews-title"
            className="font-display mt-2 text-[28px] leading-[1.08] text-[#121212] sm:text-[36px]"
          >
            Worn daily.
            <br />
            Reviewed honestly.
          </h2>
          <p className="mt-3 max-w-xs text-[13px] leading-relaxed text-[#4a4a4a]">
            Honest feedback on finish, sizing, delivery, and everyday wear from customers across India.
          </p>

          <div className="mt-6 border-y border-[#e6e6e6] py-5">
            <div className="flex items-end gap-4">
              <span className="font-display text-[44px] leading-[0.85] text-[#121212]">
                {scoreLabel}
              </span>
              <div className="pb-0.5">
                <Stars rating={Math.round(score)} size="md" />
                <p className="mt-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-[#666666]">
                  {reviewCount > 0 ? `${reviewCount} customer reviews` : 'Awaiting first review'}
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsWriting((prev) => !prev)}
            className="mt-6 inline-flex h-11 w-full cursor-pointer items-center justify-center rounded-lg bg-[#000000] px-6 text-[13px] font-semibold text-white transition-colors hover:bg-[#2a2a2a] sm:w-auto"
          >
            {isWriting ? 'Close Form' : 'Write a Review'}
          </button>

          <p className="mt-3 text-[11px] leading-relaxed text-[#666666]">
            Reviews are published after moderation. Verified badges require a delivered order.
          </p>
        </div>

        {/* Form + list */}
        <div className="lg:col-span-8">
          {/* Write a review */}
          {isWriting && (
            <div className="mb-10 rounded-xl border border-[#e6e6e6] bg-[#faf7f4]">
              {isSubmitted ? (
                <div className="px-6 py-14 text-center sm:px-10">
                  <span
                    className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#cfe3d6] bg-[#f0f7f2] text-[#18603e]"
                    aria-hidden="true"
                  >
                    <svg
                      className="h-5 w-5"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={1.6}
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                    </svg>
                  </span>
                  <h3 className="font-display mt-4 text-[26px] leading-tight text-[#121212]">
                    Thank you, your review is submitted.
                  </h3>
                  <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-[#4a4a4a]">
                    Your review for {resolvedProductName} is pending moderation and will appear once approved.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="p-5 sm:p-8">
                  <div className="border-b border-[#e2ddd6] pb-4">
                    <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#4a090c]">
                      Your Experience
                    </p>
                    <h3 className="font-display mt-1 text-[24px] leading-tight text-[#121212]">
                      Review {resolvedProductName}
                    </h3>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-[#555555]">
                      Share how it fits, looks, and feels in everyday wear (plus delivery experience).
                    </p>
                  </div>

                  <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label htmlFor="review-name" className={LABEL_CLASS}>
                        Full name *
                      </label>
                      <input
                        id="review-name"
                        type="text"
                        required
                        autoComplete="name"
                        placeholder="e.g. Priya Sharma"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                    <div>
                      <label htmlFor="review-city" className={LABEL_CLASS}>
                        City <span className="normal-case tracking-normal">(optional)</span>
                      </label>
                      <input
                        id="review-city"
                        type="text"
                        autoComplete="address-level2"
                        placeholder="e.g. Mumbai, Maharashtra"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className={INPUT_CLASS}
                      />
                    </div>
                  </div>

                  <div className="mt-4">
                    <label htmlFor="review-order-number" className={LABEL_CLASS}>
                      Order Number <span className="normal-case tracking-normal">(optional · unlocks Verified Buyer badge)</span>
                    </label>
                    <input
                      id="review-order-number"
                      type="text"
                      autoComplete="off"
                      placeholder="e.g. SAT-2026-123456"
                      value={orderNumber}
                      onChange={(e) => setOrderNumber(e.target.value)}
                      className={`${INPUT_CLASS} font-mono uppercase`}
                    />
                  </div>

                  <div className="mt-4">
                    <span className={LABEL_CLASS}>Your rating *</span>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => {
                        const active = (hoverRating || selectedRating) >= star;
                        return (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setSelectedRating(star)}
                            onMouseEnter={() => setHoverRating(star)}
                            onMouseLeave={() => setHoverRating(0)}
                            className="cursor-pointer p-1 transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-[#14110f]"
                            aria-label={`${star} star${star > 1 ? 's' : ''}`}
                            aria-pressed={selectedRating === star}
                          >
                            <svg
                              className={`h-6 w-6 ${active ? 'fill-[#c5a059]' : 'fill-[#ded5c7]'}`}
                              viewBox="0 0 20 20"
                            >
                              <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                            </svg>
                          </button>
                        );
                      })}
                      <span className="ml-1.5 text-[11px] font-medium text-[#14110f]">
                        {selectedRating} of 5
                      </span>
                    </div>
                  </div>

                  <div className="mt-4">
                    <label htmlFor="review-title" className={LABEL_CLASS}>
                      Review headline <span className="normal-case tracking-normal">(optional)</span>
                    </label>
                    <input
                      id="review-title"
                      type="text"
                      placeholder="e.g. Clean finish, lightweight and comfortable"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div className="mt-4">
                    <label htmlFor="review-content" className={LABEL_CLASS}>
                      Your feedback *
                    </label>
                    <textarea
                      id="review-content"
                      required
                      minLength={10}
                      rows={3}
                      placeholder="How does the finish look? Is sizing comfortable? How was the packaging and delivery?"
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                      className={`${INPUT_CLASS} resize-y`}
                    />
                  </div>

                  <div className="mt-4">
                    <label htmlFor="review-photo-input" className={LABEL_CLASS}>
                      Add a wear photo <span className="normal-case tracking-normal">(optional · JPG, PNG or WebP)</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-3">
                      <label
                        htmlFor="review-photo-input"
                        className="inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-[#d8d8d8] bg-white px-4 text-[12px] font-medium text-[#121212] transition-colors hover:border-[#121212]"
                      >
                        <svg className="h-4 w-4 text-[#4a090c]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.6} aria-hidden="true">
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6.827 6.175A2.31 2.31 0 015.186 7.23c-.38.054-.757.112-1.134.175C2.999 7.58 2.25 8.507 2.25 9.574V18a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9.574c0-1.067-.75-1.994-1.802-2.169a47.865 47.865 0 00-1.134-.175 2.31 2.31 0 01-1.64-1.055l-.822-1.316a2.192 2.192 0 00-1.736-1.039 48.774 48.774 0 00-5.232 0 2.192 2.192 0 00-1.736 1.039l-.821 1.316z" />
                          <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 12.75a4.5 4.5 0 11-9 0 4.5 4.5 0 019 0z" />
                        </svg>
                        <span>{photoProcessing ? 'Resizing photo…' : photoUrl ? 'Change photo' : 'Upload wrist / ear photo'}</span>
                      </label>
                      <input
                        id="review-photo-input"
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={handlePhotoChange}
                        className="sr-only"
                      />
                      {photoUrl && (
                        <div className="flex items-center gap-2">
                          <img src={photoUrl} alt="Review upload preview" width="48" height="48" className="h-12 w-12 rounded-lg border border-[#d8d8d8] object-cover" />
                          <button
                            type="button"
                            onClick={() => setPhotoUrl('')}
                            className="min-h-[44px] cursor-pointer px-2 text-[11.5px] font-medium text-[#4a090c] underline underline-offset-2"
                          >
                            Remove
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {formError && (
                    <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-red-700" role="alert">
                      {formError}
                    </p>
                  )}

                  <div className="mt-5 flex flex-col gap-3 border-t border-[#e2ddd6] pt-4 sm:flex-row sm:items-center sm:justify-between">
                    <p className="flex items-center gap-1.5 text-[11px] leading-relaxed text-[#555555]">
                      <span className="text-[#18603e]" aria-hidden="true">
                        ✓
                      </span>
                      Moderated before publishing · verified badge requires a delivered order
                    </p>
                    <button
                      type="submit"
                      className="h-11 cursor-pointer rounded-lg bg-[#000000] px-6 text-[13px] font-semibold text-white transition-colors hover:bg-[#2a2a2a]"
                    >
                      Publish Review
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Customer photo gallery strip (shown only when real photo reviews exist) */}
          {photoReviews.length > 0 && (
            <div className="mb-6 rounded-xl border border-[#e6e6e6] bg-[#faf7f4] p-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#4a090c]">
                  Customer Wear Photos ({photoReviews.length})
                </p>
                <span className="text-[11px] text-[#555555]">Tap to inspect</span>
              </div>
              <div className="mt-3 flex gap-2.5 overflow-x-auto pb-1">
                {photoReviews.slice(0, 8).map((rev) => (
                  <button
                    key={`gal-${rev.id}`}
                    type="button"
                    onClick={() =>
                      setLightboxPhoto({
                        url: rev.photoUrl || '',
                        author: rev.authorName,
                        title: rev.title
                      })
                    }
                    aria-label={`View review photo by ${rev.authorName}`}
                    className="h-20 w-20 shrink-0 cursor-pointer overflow-hidden rounded-lg border border-[#dcd6cd] bg-white transition-opacity hover:opacity-85"
                  >
                    <img src={rev.photoUrl} alt={`Worn by ${rev.authorName}`} width="80" height="80" loading="lazy" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-b border-[#e6e6e6] pb-3">
            <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#666666]">Filter</span>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`min-h-[44px] cursor-pointer border-b-2 px-1 text-[11px] font-semibold uppercase tracking-[0.1em] transition-colors ${
                filterMode === 'all'
                  ? 'border-[#121212] text-[#121212]'
                  : 'border-transparent text-[#666666] hover:text-[#121212]'
              }`}
            >
              All ({reviews.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('5star')}
              className={`flex min-h-[44px] cursor-pointer items-center gap-1.5 border-b-2 px-1 text-[11px] font-semibold uppercase tracking-[0.1em] transition-colors ${
                filterMode === '5star'
                  ? 'border-[#121212] text-[#121212]'
                  : 'border-transparent text-[#666666] hover:text-[#121212]'
              }`}
            >
              5 stars <span className="text-[#4a090c]">★</span>
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('photos')}
              className={`min-h-[44px] cursor-pointer border-b-2 px-1 text-[11px] font-semibold uppercase tracking-[0.1em] transition-colors ${
                filterMode === 'photos'
                  ? 'border-[#121212] text-[#121212]'
                  : 'border-transparent text-[#666666] hover:text-[#121212]'
              }`}
            >
              With photos ({photoReviews.length})
            </button>
          </div>

          {/* Review list */}
          {displayedReviews.length === 0 ? (
            <div className="mt-8 rounded-xl border border-[#e6e6e6] bg-[#faf7f4] px-6 py-12 text-center">
              <p className="font-display text-[22px] leading-tight text-[#121212]">
                {filterMode === 'photos'
                  ? 'No wear photos shared yet.'
                  : filterMode === '5star'
                    ? 'No 5-star reviews yet.'
                    : 'No reviews yet.'}
              </p>
              <button
                type="button"
                onClick={() => setIsWriting(true)}
                className="mt-3 min-h-[44px] cursor-pointer text-[12px] font-semibold text-[#121212] underline underline-offset-4 hover:text-[#4a090c]"
              >
                {filterMode === 'photos'
                  ? 'Be the first to share a wear photo'
                  : 'Be the first to review this piece'}
              </button>
            </div>
          ) : (
            <div className="mt-2 divide-y divide-[#e6e6e6] border-b border-[#e6e6e6]">
              {displayedReviews.map((rev) => (
                <article key={rev.id} className="py-6">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <span
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#faf7f4] font-display text-[14px] leading-none text-[#4a090c]"
                        aria-hidden="true"
                      >
                        {rev.authorName
                          .split(' ')
                          .map((n) => n[0])
                          .join('')
                          .slice(0, 2)
                          .toUpperCase()}
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-[13.5px] font-semibold text-[#121212]">
                            {rev.authorName}
                          </h3>
                          {rev.verifiedBuyer && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[#cfe3d6] bg-[#f0f7f2] px-2 py-0.5 text-[9px] font-semibold uppercase tracking-[0.08em] text-[#18603e]">
                              ✓ Verified buyer
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#666666]">
                          {rev.city} · {rev.date}
                        </p>
                      </div>
                    </div>

                    <Stars rating={rev.rating} />
                  </div>

                  <div className="mt-3.5">
                    <h4 className="text-[13.5px] font-semibold leading-snug text-[#121212]">
                      {rev.title}
                    </h4>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-[#444444]">
                      {rev.content}
                    </p>
                    {rev.photoUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          setLightboxPhoto({
                            url: rev.photoUrl || '',
                            author: rev.authorName,
                            title: rev.title
                          })
                        }
                        aria-label={`Inspect photo from ${rev.authorName}`}
                        className="mt-3 block h-24 w-24 cursor-pointer overflow-hidden rounded-lg border border-[#e6e6e6] bg-[#f6f6f6] transition-opacity hover:opacity-85"
                      >
                        <img src={rev.photoUrl} alt={`Customer wear photo by ${rev.authorName}`} width="96" height="96" loading="lazy" className="h-full w-full object-cover" />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>

      {lightboxPhoto && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-black/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Review photo by ${lightboxPhoto.author}`}
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="relative w-full max-w-lg overflow-hidden rounded-xl bg-white p-3 text-[#121212]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-2 flex items-center justify-between gap-3 px-1">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold">{lightboxPhoto.title}</p>
                <p className="text-[11px] text-[#555555]">Shared by {lightboxPhoto.author}</p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                aria-label="Close photo"
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#e6e6e6] text-[#121212] hover:border-[#121212]"
              >
                <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <img src={lightboxPhoto.url} alt={`Customer photo by ${lightboxPhoto.author}`} width="720" height="720" className="max-h-[75vh] w-full rounded-lg bg-[#f6f6f6] object-contain" />
          </div>
        </div>
      )}
    </section>
  );
}
