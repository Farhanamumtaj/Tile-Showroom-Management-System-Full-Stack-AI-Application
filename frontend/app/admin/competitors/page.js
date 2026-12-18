
'use client';

import { useEffect, useState } from 'react';
import { api, inr } from '../../../lib/api';
import { useApp } from '../../providers';

const PRICE_UNITS = [
  { value: 'PER_SQFT', label: 'Per sq.ft' },
  { value: 'PER_TILE', label: 'Per tile' },
  { value: 'PER_BOX', label: 'Per box' },
];

const TABS = [
  { value: 'NEEDS_REVIEW', label: 'Pending Review' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'REJECTED', label: 'Rejected' },
];

const emptyForm = {
  retailer: '',
  title: '',
  productUrl: '',
  extractedPrice: '',
  priceUnit: '',
  w: '',
  h: '',
  material: '',
  finish: '',
  color: '',
  pattern: '',
  tilesPerBox: '',
  boxAreaSqft: '',
};

export default function CompetitorManagementPage() {
  const { user, token, ready } = useApp();

  const [products, setProducts] = useState([]);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [selectedCandidate, setSelectedCandidate] = useState(null);
  const [activeTab, setActiveTab] = useState('NEEDS_REVIEW');

  const [form, setForm] = useState(emptyForm);

  const [loadingProducts, setLoadingProducts] = useState(false);
  const [loadingCandidates, setLoadingCandidates] = useState(false);
  const [searching, setSearching] = useState(false);
  const [enriching, setEnriching] = useState(false);
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [searchInfo, setSearchInfo] = useState(null);

  const selectedProduct = products.find(
    (product) => product.id === selectedProductId
  );

  // Load showroom products after authentication is restored.
  useEffect(() => {
    if (!ready || !token) return;

    async function loadProducts() {
      setLoadingProducts(true);
      setError('');

      try {
        const data = await api('/api/products', { token });

        const list = Array.isArray(data)
          ? data
          : data.products || [];

        setProducts(list);

        if (list.length > 0) {
          setSelectedProductId(list[0].id);
        }
      } catch (err) {
        setError(err.message);
      } finally {
        setLoadingProducts(false);
      }
    }

    loadProducts();
  }, [ready, token]);

  // Load candidates whenever the product or status tab changes.
  useEffect(() => {
    if (!token || !selectedProductId) return;

    loadCandidates();
  }, [token, selectedProductId, activeTab]);

  async function loadCandidates() {
    setLoadingCandidates(true);
    setError('');
    setSelectedCandidate(null);
    setForm(emptyForm);

    try {
      const query = new URLSearchParams({
        productId: selectedProductId,
        status: activeTab,
      });

      const data = await api(
        `/api/admin/competitor-candidates?${query.toString()}`,
        { token }
      );

      setCandidates(data.candidates || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingCandidates(false);
    }
  }

  function selectCandidate(candidate) {
    setSelectedCandidate(candidate);

    setForm({
      retailer: candidate.retailer || '',
      title: candidate.title || '',
      productUrl: candidate.productUrl || '',
      extractedPrice: candidate.extractedPrice ?? '',
      priceUnit: candidate.priceUnit || '',
      w: candidate.w ?? '',
      h: candidate.h ?? '',
      material: candidate.material || '',
      finish: candidate.finish || '',
      color: candidate.color || '',
      pattern: candidate.pattern || '',
      tilesPerBox: candidate.tilesPerBox ?? '',
      boxAreaSqft: candidate.boxAreaSqft ?? '',
    });

    setError('');
    setMessage('');
  }

  function updateForm(field, value) {
    setForm((previous) => ({
      ...previous,
      [field]: value,
    }));
  }

  // Explicitly trigger competitor discovery.
  async function searchCompetitors() {
    if (!selectedProductId) return;

    const confirmed = window.confirm(
      'Search Google Shopping for competitor listings? This uses your SerpApi quota.'
    );

    if (!confirmed) return;

    setSearching(true);
    setError('');
    setMessage('');
    setSearchInfo(null);

    try {
      const data = await api(
        `/api/admin/competitor-candidates/${selectedProductId}/search`,
        { method: 'POST', token }
      );

      setSearchInfo(data);

      setMessage(
        data.message || 'Competitor search completed.'
      );

      setActiveTab('NEEDS_REVIEW');
      await refreshPendingCandidates();
    } catch (err) {
      setError(err.message);
    } finally {
      setSearching(false);
    }
  }

  async function refreshPendingCandidates() {
    try {
      const query = new URLSearchParams({
        productId: selectedProductId,
        status: 'NEEDS_REVIEW',
      });

      const data = await api(
        `/api/admin/competitor-candidates?${query.toString()}`,
        { token }
      );

      if (activeTab === 'NEEDS_REVIEW') {
        setCandidates(data.candidates || []);
      }
    } catch (err) {
      setError(err.message);
    }
  }

  // Fetch additional retailer information for one candidate.
  async function enrichCandidate(candidate) {
    setEnriching(true);
    setError('');
    setMessage('');

    try {
      const data = await api(
        `/api/admin/competitor-candidates/${candidate.id}/enrich`,
        { method: 'POST', token }
      );

      setMessage(data.message || 'Additional details retrieved.');

      await loadCandidates();
    } catch (err) {
      setError(err.message);
    } finally {
      setEnriching(false);
    }
  }

  function buildApprovalBody() {
    return {
      retailer: form.retailer.trim(),
      title: form.title.trim(),
      productUrl: form.productUrl.trim(),
      extractedPrice: Number(form.extractedPrice),
      priceUnit: form.priceUnit,
      w: Number(form.w),
      h: Number(form.h),
      material: form.material.trim(),
      finish: form.finish.trim() || null,
      color: form.color.trim() || null,
      pattern: form.pattern.trim() || null,
      ...(form.tilesPerBox !== ''
        ? { tilesPerBox: Number(form.tilesPerBox) }
        : {}),
      ...(form.boxAreaSqft !== ''
        ? { boxAreaSqft: Number(form.boxAreaSqft) }
        : {}),
    };
  }

  function validateForm() {
    if (
      !form.retailer.trim() ||
      !form.title.trim() ||
      !form.productUrl.trim() ||
      !form.extractedPrice ||
      !form.priceUnit ||
      !form.w ||
      !form.h ||
      !form.material.trim()
    ) {
      return 'Please complete all required fields.';
    }

    if (
      Number(form.extractedPrice) <= 0 ||
      Number(form.w) <= 0 ||
      Number(form.h) <= 0
    ) {
      return 'Price and dimensions must be positive numbers.';
    }

    if (
      form.priceUnit === 'PER_BOX' &&
      !form.tilesPerBox &&
      !form.boxAreaSqft
    ) {
      return 'For box pricing, provide tiles per box or box area.';
    }

    return '';
  }

  async function approveCandidate() {
    if (!selectedCandidate) return;

    const validationError = validateForm();

    if (validationError) {
      setError(validationError);
      return;
    }

    const confirmed = window.confirm(
      'Approve this competitor listing? Its details will become a verified competitor offer visible to customers if it passes the backend comparison checks.'
    );

    if (!confirmed) return;

    setSaving(true);
    setError('');
    setMessage('');

    try {
      const data = await api(
        `/api/admin/competitor-candidates/${selectedCandidate.id}/approve`,
        {
          method: 'POST',
          token,
          body: buildApprovalBody(),
        }
      );

      setMessage(data.message || 'Competitor listing approved.');
      setSelectedCandidate(null);
      setForm(emptyForm);

      await loadCandidates();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  async function rejectCandidate() {
    if (!selectedCandidate) return;

    const reason = window.prompt(
      'Why are you rejecting this listing? (Optional)'
    );

    if (reason === null) return;

    setSaving(true);
    setError('');
    setMessage('');

    try {
      const data = await api(
        `/api/admin/competitor-candidates/${selectedCandidate.id}/reject`,
        {
          method: 'POST',
          token,
          body: { reason },
        }
      );

      setMessage(data.message || 'Candidate rejected.');
      setSelectedCandidate(null);
      setForm(emptyForm);

      await loadCandidates();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  if (!ready) {
    return <main style={styles.page}>Loading account...</main>;
  }

  if (!token) {
    return (
      <main style={styles.page}>
        <h2>Admin authentication required</h2>
        <p>Please log in with your administrator account.</p>
        <a href="/login">Go to login</a>
      </main>
    );
  }

  return (
    <main style={styles.page}>
      <div style={styles.header}>
        <div>
          <p style={styles.eyebrow}>SUMAN TILES · ADMIN</p>
          <h1 style={styles.heading}>Competitor Management</h1>
          <p style={styles.subtitle}>
            Discover, review and verify competitor tile listings.
          </p>
        </div>

        <a href="/admin" style={styles.backLink}>
          ← Owner Desk
        </a>
      </div>

      {error && <div style={styles.error}>{error}</div>}
      {message && <div style={styles.success}>{message}</div>}

      {/* Product selection and discovery */}
      <section style={styles.panel}>
        <h2 style={styles.sectionTitle}>1. Select showroom product</h2>

        {loadingProducts ? (
          <p>Loading products...</p>
        ) : products.length === 0 ? (
          <p>No showroom products found.</p>
        ) : (
          <>
            <label style={styles.label}>Showroom tile</label>

            <select
              value={selectedProductId}
              onChange={(e) => {
                setSelectedProductId(e.target.value);
                setSearchInfo(null);
                setMessage('');
              }}
              style={styles.select}
            >
              {products.map((product) => (
                <option key={product.id} value={product.id}>
                  {product.name} — {inr(product.pricePerSqft)}/sq.ft
                </option>
              ))}
            </select>

            {selectedProduct && (
              <div style={styles.productInfo}>
                <div>
                  <strong>{selectedProduct.name}</strong>
                  <p style={styles.muted}>
                    {selectedProduct.w} × {selectedProduct.h} mm
                    {' · '}
                    {selectedProduct.material || 'Material not specified'}
                  </p>
                </div>

                <div style={styles.price}>
                  {inr(selectedProduct.pricePerSqft)}
                  <span style={styles.muted}> / sq.ft</span>
                </div>
              </div>
            )}

            <button
              onClick={searchCompetitors}
              disabled={searching || !selectedProductId}
              style={styles.primaryButton}
            >
              {searching
                ? 'Searching Google Shopping...'
                : 'Search Competitor Listings'}
            </button>

            <p style={styles.hint}>
              Search results are unverified candidates. They will not appear
              to customers until you review and approve them.
            </p>

            {searchInfo && (
              <div style={styles.searchStats}>
                <span>Results: {searchInfo.searchResults ?? 0}</span>
                <span>Saved: {searchInfo.saved ?? 0}</span>
                <span>Updated: {searchInfo.updated ?? 0}</span>
                <span>Skipped: {searchInfo.skipped ?? 0}</span>
              </div>
            )}
          </>
        )}
      </section>

      {/* Candidate status tabs */}
      <section style={styles.panel}>
        <h2 style={styles.sectionTitle}>2. Review competitor candidates</h2>

        <div style={styles.tabs}>
          {TABS.map((tab) => (
            <button
              key={tab.value}
              onClick={() => {
                setActiveTab(tab.value);
                setMessage('');
                setError('');
              }}
              style={{
                ...styles.tab,
                ...(activeTab === tab.value ? styles.activeTab : {}),
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loadingCandidates ? (
          <p>Loading candidates...</p>
        ) : candidates.length === 0 ? (
          <div style={styles.empty}>
            <h3>No candidates found</h3>
            <p>
              {activeTab === 'NEEDS_REVIEW'
                ? 'Run a competitor search to discover listings for this tile.'
                : `There are no ${activeTab.toLowerCase()} candidates for this tile.`}
            </p>
          </div>
        ) : (
          <div style={styles.candidateList}>
            {candidates.map((candidate) => (
              <article key={candidate.id} style={styles.candidate}>
                {candidate.imageUrl && (
                  <img
                    src={candidate.imageUrl}
                    alt={candidate.title || 'Competitor tile'}
                    style={styles.image}
                  />
                )}

                <div style={styles.candidateContent}>
                  <strong>{candidate.title || 'Untitled listing'}</strong>

                  <p style={styles.muted}>
                    {candidate.retailer || 'Unknown retailer'}
                  </p>

                  <p style={styles.candidatePrice}>
                    {candidate.displayedPrice || (
                      candidate.extractedPrice
                        ? inr(candidate.extractedPrice)
                        : 'Price unavailable'
                    )}
                  </p>

                  <p style={styles.muted}>
                    {candidate.w && candidate.h
                      ? `${candidate.w} × ${candidate.h} mm`
                      : 'Dimensions not extracted'}
                    {' · '}
                    {candidate.material || 'Material unknown'}
                  </p>

                  <button
                    onClick={() => selectCandidate(candidate)}
                    style={styles.secondaryButton}
                  >
                    {selectedCandidate?.id === candidate.id
                      ? 'Selected'
                      : 'Review Details'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Candidate review form */}
      {selectedCandidate && (
        <section style={styles.panel}>
          <h2 style={styles.sectionTitle}>3. Verify competitor details</h2>

          <p style={styles.hint}>
            Check the retailer's original listing before approving. Correct
            any extracted values that are inaccurate.
          </p>

          {selectedCandidate.productUrl && (
            <p>
              <a
                href={selectedCandidate.productUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={styles.externalLink}
              >
                Open original competitor listing ↗
              </a>
            </p>
          )}

          <div style={styles.formGrid}>
            <FormField
              label="Retailer *"
              value={form.retailer}
              onChange={(v) => updateForm('retailer', v)}
            />

            <FormField
              label="Product title *"
              value={form.title}
              onChange={(v) => updateForm('title', v)}
            />

            <FormField
              label="Product URL *"
              value={form.productUrl}
              onChange={(v) => updateForm('productUrl', v)}
            />

            <FormField
              label="Displayed price *"
              value={form.extractedPrice}
              type="number"
              onChange={(v) => updateForm('extractedPrice', v)}
            />

            <div>
              <label style={styles.label}>Pricing unit *</label>
              <select
                value={form.priceUnit}
                onChange={(e) => updateForm('priceUnit', e.target.value)}
                style={styles.input}
              >
                <option value="">Select pricing unit</option>
                {PRICE_UNITS.map((unit) => (
                  <option key={unit.value} value={unit.value}>
                    {unit.label}
                  </option>
                ))}
              </select>
            </div>

            <FormField
              label="Width (mm) *"
              value={form.w}
              type="number"
              onChange={(v) => updateForm('w', v)}
            />

            <FormField
              label="Height (mm) *"
              value={form.h}
              type="number"
              onChange={(v) => updateForm('h', v)}
            />

            <FormField
              label="Material *"
              value={form.material}
              onChange={(v) => updateForm('material', v)}
            />

            <FormField
              label="Finish"
              value={form.finish}
              onChange={(v) => updateForm('finish', v)}
            />

            <FormField
              label="Color"
              value={form.color}
              onChange={(v) => updateForm('color', v)}
            />

            <FormField
              label="Pattern"
              value={form.pattern}
              onChange={(v) => updateForm('pattern', v)}
            />

            {form.priceUnit === 'PER_BOX' && (
              <>
                <FormField
                  label="Tiles per box"
                  value={form.tilesPerBox}
                  type="number"
                  onChange={(v) => updateForm('tilesPerBox', v)}
                />

                <FormField
                  label="Box area (sq.ft)"
                  value={form.boxAreaSqft}
                  type="number"
                  onChange={(v) => updateForm('boxAreaSqft', v)}
                />
              </>
            )}
          </div>

          <div style={styles.reviewActions}>
            <button
              onClick={approveCandidate}
              disabled={saving || activeTab !== 'NEEDS_REVIEW'}
              style={styles.approveButton}
            >
              {saving ? 'Saving...' : 'Approve Listing'}
            </button>

            <button
              onClick={rejectCandidate}
              disabled={saving || activeTab !== 'NEEDS_REVIEW'}
              style={styles.rejectButton}
            >
              Reject Listing
            </button>

            {activeTab === 'NEEDS_REVIEW' && (
              <button
                onClick={() => enrichCandidate(selectedCandidate)}
                disabled={enriching || saving}
                style={styles.secondaryButton}
              >
                {enriching ? 'Enriching...' : 'Get More Details'}
              </button>
            )}

            <button
              onClick={() => {
                setSelectedCandidate(null);
                setForm(emptyForm);
              }}
              style={styles.cancelButton}
            >
              Close
            </button>
          </div>
        </section>
      )}
    </main>
  );
}

function FormField({
  label,
  value,
  onChange,
  type = 'text',
}) {
  return (
    <div>
      <label style={styles.label}>{label}</label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={styles.input}
        min={type === 'number' ? '0' : undefined}
        step={type === 'number' ? 'any' : undefined}
      />
    </div>
  );
}

const styles = {
  page: {
    maxWidth: 1150,
    margin: '0 auto',
    padding: '32px 22px 70px',
    color: '#252525',
  },
  header: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 20,
    flexWrap: 'wrap',
    marginBottom: 28,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: 2,
    color: '#947344',
  },
  heading: {
    fontSize: 30,
    margin: '8px 0',
  },
  subtitle: {
    color: '#777',
    margin: 0,
  },
  backLink: {
    color: '#80643d',
    textDecoration: 'none',
    fontWeight: 700,
  },
  panel: {
    background: '#fff',
    border: '1px solid #e8e5df',
    borderRadius: 12,
    padding: 22,
    marginBottom: 22,
  },
  sectionTitle: {
    fontSize: 19,
    margin: '0 0 18px',
  },
  label: {
    display: 'block',
    fontSize: 13,
    fontWeight: 700,
    marginBottom: 7,
    color: '#555',
  },
  select: {
    width: '100%',
    padding: 12,
    border: '1px solid #ddd',
    borderRadius: 7,
    background: '#fff',
    fontSize: 14,
  },
  productInfo: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 15,
    flexWrap: 'wrap',
    background: '#f8f7f4',
    padding: 15,
    borderRadius: 8,
    marginTop: 15,
  },
  price: {
    fontSize: 20,
    fontWeight: 800,
  },
  muted: {
    color: '#888',
    fontSize: 13,
    margin: '6px 0',
  },
  primaryButton: {
    marginTop: 18,
    padding: '12px 19px',
    border: 0,
    borderRadius: 7,
    background: '#80643d',
    color: '#fff',
    fontWeight: 700,
    cursor: 'pointer',
  },
  hint: {
    color: '#888',
    fontSize: 13,
    lineHeight: 1.6,
  },
  searchStats: {
    display: 'flex',
    gap: 18,
    flexWrap: 'wrap',
    padding: 12,
    background: '#f8f7f4',
    borderRadius: 7,
    fontSize: 13,
    marginTop: 15,
  },
  tabs: {
    display: 'flex',
    gap: 8,
    flexWrap: 'wrap',
    marginBottom: 20,
  },
  tab: {
    padding: '10px 15px',
    border: '1px solid #ddd',
    borderRadius: 7,
    background: '#fff',
    cursor: 'pointer',
    fontWeight: 600,
    color: '#666',
  },
  activeTab: {
    background: '#80643d',
    color: '#fff',
    borderColor: '#80643d',
  },
  empty: {
    textAlign: 'center',
    padding: '35px 15px',
    color: '#777',
    background: '#faf9f7',
    borderRadius: 8,
  },
  candidateList: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
    gap: 15,
  },
  candidate: {
    display: 'flex',
    flexDirection: 'column',
    border: '1px solid #e8e5df',
    borderRadius: 9,
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: 170,
    objectFit: 'cover',
    background: '#f4f4f4',
  },
  candidateContent: {
    padding: 15,
  },
  candidatePrice: {
    fontWeight: 800,
    fontSize: 18,
    margin: '10px 0',
  },
  secondaryButton: {
    padding: '9px 13px',
    border: '1px solid #80643d',
    borderRadius: 6,
    color: '#80643d',
    background: '#fff',
    fontWeight: 700,
    cursor: 'pointer',
  },
  externalLink: {
    color: '#80643d',
    fontWeight: 700,
  },
  formGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
    gap: 16,
    marginTop: 20,
  },
  input: {
    width: '100%',
    boxSizing: 'border-box',
    padding: 11,
    border: '1px solid #ddd',
    borderRadius: 7,
    background: '#fff',
    fontSize: 14,
  },
  reviewActions: {
    display: 'flex',
    gap: 10,
    flexWrap: 'wrap',
    marginTop: 24,
  },
  approveButton: {
    padding: '11px 17px',
    background: '#28784c',
    color: '#fff',
    border: 0,
    borderRadius: 7,
    fontWeight: 700,
    cursor: 'pointer',
  },
  rejectButton: {
    padding: '11px 17px',
    background: '#a63c3c',
    color: '#fff',
    border: 0,
    borderRadius: 7,
    fontWeight: 700,
    cursor: 'pointer',
  },
  cancelButton: {
    padding: '11px 17px',
    background: '#eee',
    border: 0,
    borderRadius: 7,
    cursor: 'pointer',
  },
  error: {
    padding: 13,
    background: '#fff0f0',
    color: '#a32929',
    borderRadius: 7,
    marginBottom: 18,
  },
  success: {
    padding: 13,
    background: '#edf8f0',
    color: '#28784c',
    borderRadius: 7,
    marginBottom: 18,
  },
};
