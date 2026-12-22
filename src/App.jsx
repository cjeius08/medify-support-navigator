import { useCallback, useEffect, useId, useRef, useState } from "react";
import { CardActions, Dialog, NotePreview, PeriodTabs, ToolCard } from "./WorkspaceUI";
import { supabase, usernameEmail } from "./supabase";
import Icon from "./Icon";
import {
  ACTION_SNIPPETS, BLANK_CALL, BLANK_CASE, CASE_CODE_CATEGORIES, CASE_TYPES, CLAIM_STATUSES, EMAIL_TEMPLATES, FILTER_SKUS, FILTER_VARIANT_IDS, FRAUD_EMAIL_TYPES, FRAUD_REVIEW_STATUSES, ISSUE_SNIPPETS, MASTER_SKUS, RESOLUTION_SNIPPETS,
  ORDER_CODES, UPS_LOST_SUBCATEGORIES, appendSnippet, toggleCaseSnippet, missingCaseEmailFields, smartCaseWorkflow, buildClaimNote, buildFilterNote, buildFraudEmail, buildSmartCaseNote, buildWarrantyReply, buildReturnEmail, buildUpsEmail, canCopyWarrantyReply, canCopyReturnEmail, canCopyUpsEmail, caseQuickOptions, hasCaseAction, returnEmailKind, upsEmailKind, parseFraudOrderNumbers,
  buildCallNote, detectCallDriver, followupState, formatClock, formatDuration, periodKey, readStorage, replacementCode, trendPoints
} from "./workdeskData";
import { ACTIVE_NOW_MS, HEARTBEAT_MS, isUsageActive, summarizeUsage, usageDayKey, USAGE_TOOLS, usageTrackingTool } from "./usageAnalytics";

const FILTER_CLUB_ACTIONS = ["Filter Change / Conversion", "Rescheduled Charge Date", "Skipped Charge Date", "Cancelled Filter Club Subscription", "Added Filter Club Subscription"];
const blankFilter = { action: FILTER_CLUB_ACTIONS[0], reason: "Variant Error", search: "", selected: {}, conversions: {}, fromDate: "", toDate: "", notes: "" };
const blankOrder = { ...BLANK_CASE, category: "Warranty Replacement", reason: "WR-01" };
const blankClaim = { "Claim Number": "", "Tracking Number": "", "Claim Status": "Claim Issued", type: "Damaged", invoice: false };

function appendSku(value, sku, skus = []) { const current = value.split(",").map((item) => item.trim()).filter(Boolean); if (current.length === 1 && !skus.some((item) => item.toLowerCase() === current[0].toLowerCase())) return sku; return current.some((item) => item.toLowerCase() === sku.toLowerCase()) ? value : [...current, sku].join(", "); }
function SkuPicker({ label = "SKU", value, onChange, onSelect, skus, placeholder = "Search SKU…", optionAction = "Select", multi = false, showSuggestionsOnFocus = false, continuousEntry = false, hideChips = false }) {
  const [open, setOpen] = useState(false); const [query, setQuery] = useState(""); const picker = useRef(null); const input = useRef(null); const inputId = useId(); const resultsId = useId(); const isMulti = multi || label === "SKU"; const selected = isMulti ? value.split(",").map((item) => item.trim()).filter(Boolean) : []; const results = skus.filter((sku) => sku.toLowerCase().includes((isMulti ? query : value).toLowerCase()) && !selected.some((item) => item.toLowerCase() === sku.toLowerCase())).slice(0, 25); const hasQuery = Boolean(isMulti ? query : value); const showResults = open && (hasQuery || showSuggestionsOnFocus);
  useEffect(() => { const outside = (event) => { if (!picker.current?.contains(event.target)) setOpen(false); }; document.addEventListener("pointerdown", outside); return () => document.removeEventListener("pointerdown", outside); }, []);
  const select = (sku) => { onSelect ? onSelect(sku) : onChange(isMulti ? [...selected, sku].join(", ") : sku); setQuery(""); if (isMulti || continuousEntry) input.current?.focus({ preventScroll: true }); setOpen(false); };
  const remove = (sku) => onChange(selected.filter((item) => item.toLowerCase() !== sku.toLowerCase()).join(", "));
  return <div className="sku-field"><label htmlFor={inputId}>{label}</label><div ref={picker} className="sku-picker">{isMulti && !hideChips && selected.length > 0 && <div className="sku-chips" aria-label={`Selected ${label}s`}>{selected.map((sku) => <div key={sku} className="sku-chip"><b>{sku}</b><button type="button" aria-label={`Remove ${sku}`} onClick={() => remove(sku)}><Icon name="close" size={14}/></button></div>)}</div>}<div className="input-with-icon"><Icon name="search"/><input ref={input} id={inputId} role="combobox" autoComplete="off" aria-autocomplete="list" aria-controls={resultsId} aria-expanded={Boolean(showResults)} value={isMulti ? query : value} onFocus={() => setOpen(true)} onChange={(event) => { isMulti ? setQuery(event.target.value) : onChange(event.target.value); setOpen(true); }} onKeyDown={(event) => {
    if (event.key === "Escape") { setOpen(false); return; }
    if (!results.length || !(hasQuery || showSuggestionsOnFocus)) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) { setOpen(true); return; }
      const items = picker.current?.querySelectorAll(".sku-results button");
      items?.[event.key === "ArrowDown" ? 0 : items.length - 1]?.focus();
    }
    if (event.key === "Enter" && open) { event.preventDefault(); select(results[0]); }
  }} placeholder={placeholder}/></div>{showResults && <div id={resultsId} className="sku-results" role="group" aria-label={`Matching ${label}s`}>{results.length ? results.map((sku, index) => <button key={sku} type="button" aria-label={`${optionAction} ${sku}`} onClick={() => select(sku)} onKeyDown={(event) => {
    const keys = ["ArrowDown", "ArrowUp", "Home", "End"];
    if (event.key === "Escape") { event.preventDefault(); input.current?.focus(); setOpen(false); return; }
    if (event.key === "Enter") { event.preventDefault(); select(sku); return; }
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && index === 0) { input.current?.focus(); return; }
    const buttons = picker.current?.querySelectorAll(".sku-results button");
    const next = event.key === "Home" ? 0
      : event.key === "End" ? results.length - 1
        : Math.min(results.length - 1, Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)));
    buttons?.[next]?.focus();
  }}><span>{sku}</span><Icon name="plus" size={16}/></button>) : <p role="status">No matching SKU. Try a model like MA-50.</p>}</div>}</div></div>;
}
function QuickInsert({ value, onChange, snippets, label, toggle = false, compact = false }) {
  return <div className={`snippet-row ${toggle ? "quick-action-row" : ""}`} role="group" aria-label={`${toggle ? "Quick actions for" : "Quick insert into"} ${label.toLowerCase()}`}>
    {!compact && <span>{toggle ? "Quick actions · select to add, select again to remove" : "Quick insert"}</span>}
    <div>{snippets.map((snippet) => {
      const selected = toggle && hasCaseAction(value, snippet);
      return <button key={snippet} type="button" className={selected ? "is-selected" : ""} aria-pressed={toggle ? selected : undefined} onClick={() => onChange(toggle ? toggleCaseSnippet(value, snippet) : appendSnippet(value, snippet))}>{selected && <Icon name="check" size={13}/>} {snippet}</button>;
    })}</div>
  </div>;
}

function SmartCaseEntryField({ label, value, onChange, snippets = [], placeholder = "", rows = 3 }) {
  const lines = String(value || "").split("\n").filter(line => line.trim());
  const customLines = lines.filter(line => !snippets.some(snippet => snippet.toLowerCase() === line.trim().toLowerCase()));
  const selected = snippets.filter(snippet => hasCaseAction(value, snippet));
  const [expanded, setExpanded] = useState(() => snippets.length === 0 || customLines.length > 0);
  return <div className="span-all smart-case-entry">
    <div className="smart-case-entry-title">
      <strong>{label}</strong>
      <small>{selected.length ? `${selected.length} quick action${selected.length === 1 ? "" : "s"} selected` : "Select relevant actions or write your own"}</small>
    </div>
    {snippets.length > 0 && <QuickInsert label={label} value={value} onChange={onChange} snippets={snippets} toggle compact/>}
    <details className="smart-case-manual" open={expanded}>
      <summary onClick={(event) => { event.preventDefault(); setExpanded(current => !current); }}>{snippets.length ? `Add or edit ${label.toLowerCase()} manually` : `Write ${label.toLowerCase()} details`}{customLines.length > 0 ? ` · ${customLines.length} custom line${customLines.length === 1 ? "" : "s"}` : ""}</summary>
      <label>{label}<textarea rows={rows} value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder}/></label>
    </details>
    {customLines.length > 0 && <p className="smart-case-custom-preview">Additional text: {customLines.join(" · ")}</p>}
  </div>;
}

function SmartCaseExtraFields({ orderDate, claimNumber, isUps, onChange }) {
  const [expanded, setExpanded] = useState(() => Boolean(orderDate || (isUps && claimNumber)));
  return <div className="span-all smart-case-extras">
    <details open={expanded}>
      <summary onClick={(event) => { event.preventDefault(); setExpanded(current => !current); }}>Additional case details{orderDate || (isUps && claimNumber) ? " · filled in" : " · optional"}</summary>
      <div className="smart-case-extras-grid">
        <label>Order Date<input value={orderDate || ""} onChange={(event) => onChange("Order Date", event.target.value)}/></label>
        {isUps && <label>Claim Number<input value={claimNumber || ""} onChange={(event) => onChange("Claim Number", event.target.value)} placeholder="Optional claim reference"/></label>}
      </div>
    </details>
  </div>;
}

function EmailCopyChecklist({ label, missing }) {
  const ready = missing.length === 0;
  return <div className={`email-copy-checklist ${ready ? "is-ready" : ""}`} role="status" aria-label={`${label} copy checklist`}>
    <strong><Icon name={ready ? "check" : "alert"} size={15}/>{ready ? "Ready to copy — review the email before sending." : "Complete these fields before copying:"}</strong>
    {!ready && <ul>{missing.map(item => <li key={item}>{item}</li>)}</ul>}
  </div>;
}


function CallTimer({ running, seconds, onStart, onStop, onNew }) {
  return <section className={`timer-bar ${running ? "timer-running" : ""}`} aria-label="Call Timer">
    <div className="timer-label"><span className="timer-icon"><Icon name="phone" size={22}/></span><div><strong>Call Timer</strong><span className="timer-state" role="status"><i className={`status-dot ${running ? "running" : ""}`}/>{running ? "Call in progress" : "Ready for call"}</span></div></div>
    <strong className="timer-count" aria-label={`Elapsed time ${formatClock(seconds)}`}>{formatClock(seconds)}</strong>
    <p className="timer-hint">Stop &amp; Save creates a call report.</p>
    <div className="timer-actions"><button className={running ? "secondary-button" : "primary-button"} disabled={running} onClick={onStart}><Icon name="play"/>Start</button><button className={running ? "primary-button" : "secondary-button"} disabled={!running} onClick={onStop}><Icon name="stop"/>Stop &amp; Save</button><button className="ghost-button" onClick={onNew}><Icon name="plus"/>New Call</button></div>
  </section>;
}

function CallNotes({ call, setCall, followup, setFollowup, text, copy, reset, fold, toggle, onUse }) {
  const update = (field, value) => setCall({ ...call, [field]: value });
  return <ToolCard id="tool-call" title="Call Notes" icon="note" open={fold} onToggle={toggle} className="call-notes-card" onUse={onUse}>
    <div className="call-notes-actions" aria-label="Call Notes actions"><button className="ghost-button reset-button" onClick={reset}><Icon name="reset"/>Reset</button><button className="primary-button" onClick={() => copy("Call Notes", text, false)}><Icon name="copy"/>Copy Note</button></div>
    <div className="call-notes-grid"><div className="call-form">
      <fieldset className="form-group"><legend>Customer details</legend><div className="field-layout customer-fields">
        {["Spoke With", "Name on the Account", "Order Num", "Email Address", "Contact #"].map((field) => <label key={field}>{field}<input value={call[field]} onChange={(event) => update(field, event.target.value)}/></label>)}
      </div></fieldset>
      <fieldset className="form-group"><legend>Conversation</legend><div className="stack-fields unpadded">
        <label>Reason for Calling<textarea rows="3" value={call["Reason for Calling"]} onChange={(event) => update("Reason for Calling", event.target.value)} placeholder="What does the customer need help with?"/></label>
        <label>ACTION TAKEN<textarea rows="4" value={call["ACTION TAKEN"]} onChange={(event) => update("ACTION TAKEN", event.target.value)} placeholder="Record the actions you completed…"/></label>
        <QuickInsert label="ACTION TAKEN" value={call["ACTION TAKEN"]} onChange={(value) => update("ACTION TAKEN", value)} snippets={ACTION_SNIPPETS}/>
      </div></fieldset>
      <fieldset className="form-group"><legend>Call details &amp; follow-up</legend><div className="field-layout">
        <label>Offered FC/Cross Sell<select value={call["Offered FC/Cross Sell"]} onChange={(event) => update("Offered FC/Cross Sell", event.target.value)}><option value="">Select Y or N…</option><option value="Y">Y</option><option value="N">N</option></select></label>
        <label>AC Call ID<input value={call["AC Call ID"]} onChange={(event) => update("AC Call ID", event.target.value)}/></label>
        <div className={`followup-box span-all ${followup.needed ? "is-needed" : ""}`}><label className="check-label"><input type="checkbox" checked={followup.needed} onChange={(event) => setFollowup({ ...followup, needed: event.target.checked })}/><span>Follow-up needed</span></label>{followup.needed && <div className="followup-fields"><label>Follow-up Date<input type="date" value={followup.date} onChange={(event) => setFollowup({ ...followup, date: event.target.value })}/></label><label>Follow-up Note<input value={followup.note} onChange={(event) => setFollowup({ ...followup, note: event.target.value })} placeholder="What needs to happen next?"/></label></div>}</div>
      </div></fieldset>
    </div><NotePreview text={text} onCopy={() => copy("Call Notes", text, false)}/></div>
  </ToolCard>;
}

function FilterCard({ filter, setFilter, text, copy, agent, fold, toggle, onUse }) {
  // New preference: migrate the previous SKU-only/ID-only behavior to full notes.
  const [autoCopyMode, setAutoCopyMode] = useState(() =>
    readStorage("medify-filter-note-auto-copy", "note") === "off" ? "off" : "note");
  const [skuCopyStatus, setSkuCopyStatus] = useState("");
  const skuCopyRequest = useRef(0);
  const filterFields = useRef(null);
  const focusAfterReset = useRef(false);
  useEffect(() => {
    if (!focusAfterReset.current) return;
    focusAfterReset.current = false;
    filterFields.current?.querySelector(".filter-sku-entry input")?.focus();
  }, [filter]);
  const clearCopyStatus = () => { skuCopyRequest.current++; setSkuCopyStatus(""); };
  const autoCopyNote = async (next) => {
    if (autoCopyMode === "off") return;
    const request = ++skuCopyRequest.current;
    if (!Object.entries(next.selected || {}).some(([sku, count]) => FILTER_SKUS.includes(sku) && Number(count) > 0)) {
      setSkuCopyStatus("No filters selected. Clipboard unchanged.");
      return;
    }
    // Copy from the committed next draft, not the previous render or the typed query.
    setSkuCopyStatus("");
    try {
      await navigator.clipboard.writeText(buildFilterNote(next, agent));
      if (skuCopyRequest.current === request) setSkuCopyStatus("Full note copied. Ready to paste (Ctrl+V).");
    } catch {
      if (skuCopyRequest.current === request) setSkuCopyStatus("Auto-copy blocked. Use Copy Note to retry.");
    }
  };
  const commitFilter = (next) => { setFilter(next); void autoCopyNote(next); };
  const resetFilter = () => {
    clearCopyStatus();
    focusAfterReset.current = true;
    setFilter({ ...blankFilter });
  };
  const quickReset = <button type="button" className="ghost-button filter-quick-reset" aria-label="Reset Filter Club Subscription" onClick={resetFilter}><Icon name="reset"/>Reset</button>;
  const changeAutoCopyMode = (mode) => {
    clearCopyStatus();
    setAutoCopyMode(mode);
    localStorage.setItem("medify-filter-note-auto-copy", JSON.stringify(mode));
  };
  const selected = Object.entries(filter.selected || {}).filter(([, count]) => Number(count) > 0);
  const conversions = filter.conversions || {};
  const action = FILTER_CLUB_ACTIONS.includes(filter.action) ? filter.action : FILTER_CLUB_ACTIONS[0];
  const isFilterChange = action === FILTER_CLUB_ACTIONS[0];
  const isAdded = action === "Added Filter Club Subscription";
  const needsDates = action === "Rescheduled Charge Date" || action === "Skipped Charge Date";
  const validDates = Boolean(filter.fromDate && filter.toDate && filter.toDate >= filter.fromDate);
  const copyDisabled = (needsDates && !validDates) || (isAdded && selected.length === 0);
  const add = (sku) => commitFilter({ ...filter, search: "", selected: { ...filter.selected, [sku]: (Number(filter.selected?.[sku]) || 0) + 1 } });
  const quantity = (sku, change) => {
    const count = Math.max(0, (Number(filter.selected[sku]) || 0) + change);
    const nextSelected = { ...filter.selected, [sku]: count };
    const nextConversions = { ...conversions };
    if (count === 0) delete nextConversions[sku];
    else if (nextConversions[sku]) nextConversions[sku] = {
      ...nextConversions[sku],
      sourceQuantity: Math.min(count, Math.max(1, Number(nextConversions[sku].sourceQuantity) || 1))
    };
    commitFilter({ ...filter, selected: nextSelected, conversions: nextConversions });
  };
  const remove = (sku) => {
    const nextSelected = { ...filter.selected }; delete nextSelected[sku];
    const nextConversions = { ...conversions }; delete nextConversions[sku];
    commitFilter({ ...filter, selected: nextSelected, conversions: nextConversions });
  };
  const startConversion = (sku) => setFilter({ ...filter, conversions: {
    ...conversions, [sku]: conversions[sku] || { sku: "", sourceQuantity: 1, quantity: 1 }
  } });
  const cancelConversion = (sku) => {
    const nextConversions = { ...conversions }; delete nextConversions[sku];
    commitFilter({ ...filter, conversions: nextConversions });
  };
  const updateConversion = (sku, patch, committed = true) => {
    const next = { ...filter, conversions: { ...conversions, [sku]: { ...(conversions[sku] || {}), ...patch } } };
    if (committed) commitFilter(next); else { clearCopyStatus(); setFilter(next); }
  };

  return <ToolCard id="tool-filter" title="Filter Club Subscription" icon="package" open={fold} onToggle={toggle} onUse={onUse}>
    <div className="stack-fields" ref={filterFields}>
      <div className="filter-entry-row"><label>Subscription Action<select value={action} onChange={(event) => { clearCopyStatus(); setFilter({ ...blankFilter, action: event.target.value }); }}>{FILTER_CLUB_ACTIONS.map((item) => <option key={item}>{item}</option>)}</select></label>{!(isFilterChange || isAdded) && quickReset}</div>
      {isFilterChange && <label>Reason<select value={filter.reason} onChange={(event) => commitFilter({ ...filter, reason: event.target.value })}><option>Variant Error</option><option>Swapped Filter</option><option>Wrong Filter Received</option><option>Filter Variant Request</option></select></label>}
      {(isFilterChange || isAdded) && <div className="filter-entry-row filter-sku-entry"><SkuPicker label={isAdded ? "Added Filter SKU(s)" : "Filter Model(s)"} value={filter.search} onChange={(search) => setFilter({ ...filter, search })} onSelect={add} skus={FILTER_SKUS} placeholder="Search filter SKU…" optionAction="Add" continuousEntry/>{quickReset}</div>}
      {(isFilterChange || isAdded) && <div className="filter-auto-copy">
        <label>Auto-copy on selection<select value={autoCopyMode} onChange={(event) => changeAutoCopyMode(event.target.value)}><option value="note">Full note (automatic)</option><option value="off">Off</option></select></label>
        <p className="conversion-help">Select a SKU or press Enter to copy the full updated note, including all selected filters and Variant IDs. Paste with Ctrl+V. Keep typing to add another.</p>
        <p className="filter-copy-status" role="status" aria-live="polite">{skuCopyStatus}</p>
      </div>}
      {(isFilterChange || isAdded) && selected.length > 0 && <div className="filter-selection-list" aria-label="Selected filter quantities">{selected.map(([sku, amount]) => {
        const conversion = conversions[sku];
        const targetSku = FILTER_SKUS.includes(conversion?.sku) && conversion.sku !== sku ? conversion.sku : "";
        const originalVariantId = FILTER_VARIANT_IDS[sku] || "Not assigned";
        const targetVariantId = targetSku ? (FILTER_VARIANT_IDS[targetSku] || "Not assigned") : "";
        const sourceQuantity = Math.min(Number(amount), Math.max(1, Math.floor(Number(conversion?.sourceQuantity) || 1)));
        const targetQuantity = Math.max(1, Math.floor(Number(conversion?.quantity) || 1));
        const remaining = Number(amount) - sourceQuantity;
        return <div className="filter-selection" key={sku}>
          <div className="sku-chip filter-sku-chip">
            <span className="filter-sku-details"><b>{sku}</b><small>{isAdded ? "Variant ID#" : "Original Variant ID#"}: {originalVariantId}</small></span>
            <span className="filter-row-actions"><button aria-label={`Decrease ${sku}`} onClick={() => quantity(sku, -1)}>−</button><output aria-label={`${sku} quantity`}>{amount}</output><button aria-label={`Increase ${sku}`} onClick={() => quantity(sku, 1)}>+</button>{isFilterChange && (conversion ? <button className="text-button convert-button" onClick={() => cancelConversion(sku)}>Cancel conversion</button> : <button className="text-button convert-button" onClick={() => startConversion(sku)}>Convert</button>)}<button aria-label={`Remove ${sku}`} onClick={() => remove(sku)}><Icon name="close" size={14}/></button></span>
          </div>
          {isFilterChange && conversion && <div className="conversion-box">
            <div className="conversion-heading"><strong>Convert part of {sku}</strong><span>Original: {sku} x{amount}</span></div>
            <p className="conversion-help">Only convert the filters that match the address, frequency and charge date. Leave the others unchanged.</p>
            <SkuPicker label={`Convert ${sku} to`} value={conversion.sku || ""} onChange={(selectedSku) => updateConversion(sku, { sku: selectedSku }, false)} onSelect={(selectedSku) => updateConversion(sku, { sku: selectedSku })} skus={FILTER_SKUS.filter((item) => item !== sku)} placeholder="Search converted SKU…" optionAction="Use"/>
            <div className="conversion-details">
              <label>Original quantity to convert for {sku}<input type="number" min="1" max={amount} step="1" value={sourceQuantity} onChange={(event) => updateConversion(sku, { sourceQuantity: Math.min(Number(amount), Math.max(1, Math.floor(Number(event.target.value) || 1))) })}/></label>
              <label>Converted quantity for {sku}<input type="number" min="1" step="1" value={targetQuantity} onChange={(event) => updateConversion(sku, { quantity: Math.max(1, Math.floor(Number(event.target.value) || 1)) })}/></label>
            </div>
            {targetSku && <>
              <div className="conversion-variants">
                <div className="variant-result"><span>Original SKU · Variant ID</span><b>{sku}</b><small>Original Variant ID#: {originalVariantId}</small></div>
                <div className="variant-result"><span>Converted SKU · Variant ID</span><b>{targetSku}</b><small>New Variant ID#: {targetVariantId}</small></div>
              </div>
              <div className="conversion-counts" aria-label={`Conversion summary for ${sku}`}>
                <div><b>{sourceQuantity}</b><span>Original filters converted</span></div>
                <div><b>{remaining}</b><span>Original filters unchanged</span></div>
              </div>
            </>}
          </div>}
        </div>;
      })}</div>}
      {needsDates && <div className="field-layout">
        <label>From Charge Date<input type="date" value={filter.fromDate || ""} onChange={(event) => setFilter({ ...filter, fromDate: event.target.value })}/></label>
        <label>To Charge Date<input type="date" min={filter.fromDate || undefined} value={filter.toDate || ""} onChange={(event) => setFilter({ ...filter, toDate: event.target.value })}/></label>
      </div>}
      {copyDisabled && <p className="conversion-help" role="status">{needsDates ? "Enter valid From and To charge dates to copy this note." : "Select at least one filter SKU to copy this note."}</p>}
      <label>Additional Notes<textarea rows="3" value={filter.notes} onChange={(event) => { clearCopyStatus(); setFilter({ ...filter, notes: event.target.value }); if (autoCopyMode !== "off" && selected.length) setSkuCopyStatus("Notes edited. Select a filter again or use Copy Note to update the clipboard."); }} placeholder="Add any supporting details…"/></label>
    </div><CardActions preview={text} copyDisabled={copyDisabled} onCopy={() => copy("Filter Club Subscription", text)} onReset={resetFilter}/>
  </ToolCard>;
}

function ClaimCard({ claims, setClaims, text, copy, fold, toggle, onUse }) {
  const update = (index, field, value) => setClaims(claims.map((claim, i) => i === index ? { ...claim, [field]: value } : claim));
  const add = () => setClaims([...claims, { ...blankClaim }]);
  const blankOrderEntry = () => ({ number: "", tracking: [""], SKU: "", quantities: {} });
  return <ToolCard id="tool-claim" title="UPS Claim" icon="truck" open={fold} onToggle={toggle} onUse={onUse}>
    <div>{claims.map((claim, index) => {
      const orders = claim.orders?.length ? claim.orders : [{ ...blankOrderEntry(), tracking: [claim["Tracking Number"] || ""] }];
      const setOrders = values => setClaims(claims.map((c, i) => i === index ? { ...c, orders: values, "Tracking Number": "" } : c));
      const editOrder = (oi, patch) => setOrders(orders.map((order, i) => i === oi ? { ...order, ...patch } : order));
      return <div className="claim-entry" key={index}><b>Claim {index + 1}</b>
        <div className="field-layout claim-fields">
          <label>Claim type<select value={claim.type || "Damaged"} onChange={event => update(index, "type", event.target.value)}><option>Damaged</option><option>Lost</option></select></label>
        </div>
        <div className="stack-fields unpadded">
          {orders.map((order, oi) => {
            const skus = String(order.SKU || "").split(",").map(s => s.trim()).filter(Boolean);
            const tracking = order.tracking?.length ? order.tracking : [""];
            const qty = sku => order.quantities?.[sku] || 1;
            return <fieldset className="form-group" key={oi}><legend>Order {oi + 1}</legend><div className="stack-fields unpadded">
              <label>{oi === 0 ? "Order Number" : `Order Number ${oi + 1}`}<input value={order.number || ""} onChange={event => editOrder(oi, { number: event.target.value })}/></label>
              <SkuPicker label={`Order ${oi + 1} SKU`} multi hideChips value={order.SKU || ""} skus={MASTER_SKUS} onChange={value => editOrder(oi, { SKU: value, quantities: Object.fromEntries(value.split(",").map(s => s.trim()).filter(Boolean).map(s => [s, qty(s)])) })}/>
              {skus.map(sku => <div className="sku-chip filter-sku-chip" key={sku}><b>{sku}</b><span className="filter-row-actions">
                <button type="button" aria-label={`Decrease order ${oi + 1} ${sku}`} disabled={qty(sku) <= 1} onClick={() => editOrder(oi, { quantities: { ...order.quantities, [sku]: qty(sku) - 1 } })}>−</button>
                <output aria-label={`Order ${oi + 1} ${sku} quantity`}>{qty(sku)}</output>
                <button type="button" aria-label={`Increase order ${oi + 1} ${sku}`} onClick={() => editOrder(oi, { quantities: { ...order.quantities, [sku]: Math.min(Number.MAX_SAFE_INTEGER, qty(sku) + 1) } })}>+</button>
                <button type="button" aria-label={`Remove order ${oi + 1} ${sku}`} onClick={() => editOrder(oi, { SKU: skus.filter(s => s !== sku).join(", "), quantities: Object.fromEntries(skus.filter(s => s !== sku).map(s => [s, qty(s)])) })}><Icon name="close" size={14}/></button>
              </span></div>)}
              {tracking.map((value, ti) => <div className="stack-fields unpadded" key={ti}>
                <label>{`Order ${oi + 1} Tracking Number ${ti + 1}`}<input value={value} onChange={event => editOrder(oi, { tracking: tracking.map((v, i) => i === ti ? event.target.value : v) })}/></label>
                {ti > 0 && <button type="button" className="text-button" onClick={() => editOrder(oi, { tracking: tracking.filter((_, i) => i !== ti) })}>Remove tracking {ti + 1}</button>}
              </div>)}
              <button type="button" className="secondary-button" onClick={() => editOrder(oi, { tracking: [...tracking, ""] })}>+ Add Tracking Number</button>
              {orders.length > 1 && <button type="button" className="text-button" onClick={() => setOrders(orders.filter((_, i) => i !== oi))}>Remove Order {oi + 1}</button>}
            </div></fieldset>;
          })}
          <button type="button" className="outline-button" onClick={() => setOrders([...orders, blankOrderEntry()])}><Icon name="plus"/>Add Order Number</button>
        </div>
        <div className="field-layout claim-fields">
          <label>Claim Number<input aria-label="Claim Number" value={claim["Claim Number"]} onChange={event => update(index, "Claim Number", event.target.value)}/></label>
          <label>Claim Status<select value={claim["Claim Status"]} onChange={event => update(index, "Claim Status", event.target.value)}>{CLAIM_STATUSES.map(status => <option key={status}>{status}</option>)}</select></label>
        </div>
        <label className="invoice-check"><input type="checkbox" checked={claim.invoice} onChange={event => update(index, "invoice", event.target.checked)}/><span><Icon name="check"/>Uploaded Invoice</span></label>
        {claims.length > 1 && <button className="text-button" onClick={() => setClaims(claims.filter((_, i) => i !== index))}>Remove</button>}
      </div>;
    })}</div>
    <button className="outline-button" onClick={add}><Icon name="plus"/>Add another claim</button>
    <CardActions preview={text} onCopy={() => copy("UPS Claims", text)} onReset={() => setClaims([blankClaim])}/>
  </ToolCard>;
}

function SmartCaseCard({ general, setGeneral, order, setOrder, text, copy, fold, toggle, onUse }) {
  const [fraudEmailType, setFraudEmailType] = useState("");
  const [fraudCustomerName, setFraudCustomerName] = useState("");
  const [editedEmail, setEditedEmail] = useState(null);
  const [editedWarrantyReply, setEditedWarrantyReply] = useState(null);
  const [editedReturnEmail, setEditedReturnEmail] = useState(null);
  const [editedUpsEmail, setEditedUpsEmail] = useState(null);
  const caseType = CASE_TYPES.includes(general.caseType) ? general.caseType : "General Inquiry";
  const isUps = caseType === "UPS Lost Claim" || caseType === "UPS Damaged Claim";
  const isUpsLost = caseType === "UPS Lost Claim";
  const upsEmailType = upsEmailKind(general);
  const upsEmail = editedUpsEmail ?? buildUpsEmail(general);
  const upsEmailCopyReady = canCopyUpsEmail(general);
  const isWarranty = caseType === "Warranty Replacement";
  const isReturn = caseType === "Return / Refund";
  const isIncorrectFilter = isReturn && ["Wrong Filter Received", "Ordered Incorrect Filter"].some(reason => hasCaseAction(general.Issue, reason));
  const returnEmailType = returnEmailKind(general);
  const returnEmail = editedReturnEmail ?? buildReturnEmail(general);
  const returnEmailCopyReady = canCopyReturnEmail(general);
  const isFraudReview = caseType === "Flagged for Fraud Review";
  const isHighRiskFlagged = caseType === "Fraud / High Risk" && hasCaseAction(general.Issue, "Flagged for Fraud");
  const warrantyProcessed = ["Processed replacement", "Processed advance replacement"].some(action => hasCaseAction(general.Resolution, action));
  const warrantyAddressUpdated = hasCaseAction(general["Action Taken"], "Address updated");
  const warrantyReply = editedWarrantyReply ?? buildWarrantyReply(general);
  const warrantyCopyReady = canCopyWarrantyReply(general);
  const customerResolution = general.customerResolution || "";
  const snippets = caseQuickOptions(caseType, customerResolution);
  const workflow = smartCaseWorkflow({ ...general, caseType });
  const codeCategory = CASE_CODE_CATEGORIES[caseType] || (isUps && customerResolution === "Replacement" ? "UPS" : "");
  const codes = codeCategory ? ORDER_CODES[codeCategory] || [] : [];
  const effectiveReason = codes.some(([code]) => code === order.reason) && order.category === codeCategory
    ? order.reason
    : (isUps ? (caseType === "UPS Lost Claim" ? "UPS | Lost | XXXXXX" : "UPS | Damaged | XXXXXX") : codes[0]?.[0]);
  const orderCode = codes.find(([code]) => code === effectiveReason) || null;
  const codeText = orderCode ? replacementCode(codeCategory, orderCode[0], general["Order ID"] || "") : "";
  const hasReturnLabel = [general.Issue, general.Resolution].some(value => String(value || "").split("\n").some(line => line.trim() === "Sent RL for return"));
  const showTracking = isUps || hasReturnLabel;
  const fraudOrderNumbers = general["Order ID"] || "";
  const fraudEmailBody = editedEmail ?? buildFraudEmail(fraudEmailType, fraudCustomerName, fraudOrderNumbers);
  const canCopyEmail = Boolean(fraudCustomerName.trim() && parseFraudOrderNumbers(fraudOrderNumbers).length);
  const hasPreviousOrderDraft = ["Order ID", "Order Date", "SKU", "Quantity", "Issue", "Resolution"].some(key => String(order[key] || "").trim());
  const restorePreviousOrderDraft = () => {
    const savedType = Object.entries(CASE_CODE_CATEGORIES).find(([, category]) => category === order.category)?.[0]
      || (order.category === "UPS" ? (order.reason?.includes("Damaged") ? "UPS Damaged Claim" : "UPS Lost Claim") : "General Inquiry");
    setGeneral({
      ...BLANK_CASE,
      ...Object.fromEntries(["Order ID", "Order Date", "SKU", "Quantity", "Issue", "Resolution"].map(key => [key, order[key] || ""])),
      caseType: savedType
    });
    setFraudEmailType("");
    setEditedEmail(null);
    setEditedWarrantyReply(null);
    setEditedReturnEmail(null);
    setEditedUpsEmail(null);
  };


  const update = (field, value) => {
    const next = { ...general, [field]: value };
    if (field === "Issue" && caseType === "Fraud / High Risk" && !hasCaseAction(value, "Flagged for Fraud")) {
      delete next.fraudReviewStatus;
    }
    if ((field === "Issue" || field === "Resolution") && !isUps) {
      const rl = [next.Issue, next.Resolution].some(text => String(text || "").split("\n").some(line => line.trim() === "Sent RL for return"));
      if (!rl) { delete next["Tracking Number"]; delete next.trackingNumberFields; }
    }
    if (field === "Order ID") { delete next.orderIdFields; setEditedEmail(null); }
    if (["Customer Name", "Product Model", "Replacement Order ID", "Updated Shipping Address", "Action Taken", "Resolution"].includes(field)) setEditedWarrantyReply(null);
    setEditedReturnEmail(null);
    setEditedUpsEmail(null);
    setGeneral(next);
  };
  const orderIdFields = Array.isArray(general.orderIdFields) && general.orderIdFields.length
    ? general.orderIdFields : [general["Order ID"] || ""];
  const updateOrderIds = (values) => {
    setGeneral({ ...general, orderIdFields: values, "Order ID": values.map(value => value.trim()).filter(Boolean).join(", ") });
    setEditedEmail(null);
    setEditedReturnEmail(null);
    setEditedUpsEmail(null);
  };
  const trackingNumberFields = Array.isArray(general.trackingNumberFields) && general.trackingNumberFields.length
    ? general.trackingNumberFields : [general["Tracking Number"] || ""];
  const updateTrackingNumbers = values => {
    setGeneral({ ...general, trackingNumberFields: values, "Tracking Number": values.map(value => value.trim()).filter(Boolean).join(", ") });
    setEditedReturnEmail(null);
    setEditedUpsEmail(null);
  };
  const selectedSkus = String(general.SKU || "").split(",").map(sku => sku.trim()).filter(Boolean);
  const skuQuantity = sku => general.skuQuantities?.[sku] || (selectedSkus.length === 1 && Number(general.Quantity) > 0 ? Number(general.Quantity) : 1);
  const updateSkus = (value, changedSku, delta = 0) => {
    const skus = value.split(",").map(sku => sku.trim()).filter(Boolean);
    const quantities = Object.fromEntries(skus.map(sku => [sku, Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, skuQuantity(sku) + (sku === changedSku ? delta : 0)))]));
    setGeneral({ ...general, SKU: skus.join(", "), Quantity: "", skuQuantities: quantities });
    setEditedReturnEmail(null);
    setEditedUpsEmail(null);
  };
  const selectCaseType = (nextType) => {
    if (nextType === caseType) return;
    const next = { ...general, caseType: nextType, Issue: "", Resolution: "", "Action Taken": "", customerResolution: "", selectedTemplate: "" };
    delete next["Claim Number"];
    delete next["Claim Status"];
    delete next["Tracking Number"];
    delete next.trackingNumberFields;
    delete next.fraudReviewStatus;
    delete next.returnOutcome;
    delete next.returnEmailTemplate;
    delete next.upsLostSubcategory;
    for (const field of ["Customer Name", "Product Model", "Replacement Order ID", "Updated Shipping Address"]) delete next[field];
    setGeneral(next);
    const category = CASE_CODE_CATEGORIES[nextType] || (nextType.startsWith("UPS ") ? "UPS" : "");
    if (category) {
      const preferred = nextType === "UPS Lost Claim" ? "UPS | Lost | XXXXXX"
        : nextType === "UPS Damaged Claim" ? "UPS | Damaged | XXXXXX"
        : ORDER_CODES[category]?.[0]?.[0] || "";
      setOrder({ ...order, category, reason: preferred });
    }
    setFraudEmailType("");
    setEditedEmail(null);
    setEditedWarrantyReply(null);
    setEditedReturnEmail(null);
    setEditedUpsEmail(null);
  };
  const applyTemplate = (name) => {
    if (!name) return;
    const template = EMAIL_TEMPLATES[name];
    if (!template) return;
    const targetType = (Boolean(FRAUD_EMAIL_TYPES[name]) || name === "High Risk of Fraud Detected")
      ? "Fraud / High Risk"
      : name === "UPS Lost" ? "UPS Lost Claim"
      : name === "UPS Damaged" ? "UPS Damaged Claim"
      : name === "Return / Refund" || name === "Wrong Filter Return" || name === "Order Returned – Processed Refund" || name === "RTSed"
        ? "Return / Refund"
        : name === "Warranty Photo Request" || name === "Warranty Replacement Reply"
          ? "Warranty Replacement"
          : name === "Cancellation Confirmation" || name === "Subscription Cancellation" || name === "Address Update"
            ? "Subscription / Filter Club"
            : "General Inquiry";
    const next = { ...general, returnOutcome: "", returnEmailTemplate: "", upsLostSubcategory: "", ...template, caseType: targetType, selectedTemplate: name, "Action Taken": "", customerResolution: "" };
    delete next["Claim Number"]; delete next["Claim Status"];
    delete next.fraudReviewStatus;
    if (!["Warranty Replacement", "Return / Refund", "UPS Lost Claim", "UPS Damaged Claim"].includes(targetType)) delete next["Customer Name"];
    if (targetType !== "Warranty Replacement") for (const field of ["Product Model", "Updated Shipping Address"]) delete next[field];
    if (!["Warranty Replacement", "UPS Lost Claim", "UPS Damaged Claim"].includes(targetType)) delete next["Replacement Order ID"];
    if (targetType === "UPS Lost Claim" || targetType === "UPS Damaged Claim") next["Replacement Order ID"] = "";
    const rl = [next.Issue, next.Resolution].some(text => String(text || "").split("\n").some(line => line.trim() === "Sent RL for return"));
    if (!rl) { delete next["Tracking Number"]; delete next.trackingNumberFields; }
    setGeneral(next);
    if (CASE_CODE_CATEGORIES[targetType]) {
      const category = CASE_CODE_CATEGORIES[targetType];
      setOrder({ ...order, category, reason: ORDER_CODES[category]?.[0]?.[0] || "" });
    }
    setFraudEmailType(FRAUD_EMAIL_TYPES[name] || "");
    setEditedEmail(null);
    setEditedWarrantyReply(null);
    setEditedReturnEmail(null);
    setEditedUpsEmail(null);
  };
  const reset = () => {
    setGeneral({ ...BLANK_CASE, caseType: "General Inquiry" });
    setOrder(blankOrder);
    setFraudEmailType("");
    setFraudCustomerName("");
    setEditedEmail(null);
    setEditedWarrantyReply(null);
    setEditedReturnEmail(null);
    setEditedUpsEmail(null);
  };
  return <ToolCard id="tool-general" title="Smart Case Notes" icon="note" open={fold} onToggle={toggle} onUse={onUse}>
    <div className="smart-case-heading">
      <label>Case Type<select value={caseType} onChange={(event) => selectCaseType(event.target.value)}>{CASE_TYPES.map(type => <option key={type}>{type}</option>)}</select></label>
      <p>Only the relevant fields and quick inserts are shown for the selected case.</p>
    </div>
    {hasPreviousOrderDraft && <div className="smart-case-restore"><button type="button" className="secondary-button" onClick={restorePreviousOrderDraft}><Icon name="reset"/>Load saved Order Codes draft</button><small>Recovers fields from the previous Order Codes / Replacement tool.</small></div>}
    <div className="template-picker"><label>Saved template<select value={EMAIL_TEMPLATES[general.selectedTemplate] ? general.selectedTemplate : ""} onChange={(event) => applyTemplate(event.target.value)}><option value="">Select a starting template…</option>{Object.keys(EMAIL_TEMPLATES).map((name) => <option key={name}>{name}</option>)}</select></label><small>Selected template stays visible while you edit. Saved templates remain editable, including both fraud email templates.</small></div>
    {workflow && <section className="smart-workflow-guide" aria-label="Smart Case workflow guidance">
      <div><Icon name="note" size={16}/><strong>Smart workflow · {workflow.stage}</strong></div>
      <p>{workflow.next}</p>
      <small>Email and note previews update automatically from your recorded actions. Only select steps actually completed.</small>
    </section>}
    <div className="field-layout compact-fields">
      {isFraudReview ? <>
        <label>Order Number<input value={general["Order ID"] || ""} onChange={(event) => update("Order ID", event.target.value)} placeholder="Enter order number"/></label>
        <label>Order Date<input value={general["Order Date"] || ""} onChange={(event) => update("Order Date", event.target.value)} placeholder="Enter order date"/></label>
        <label className="span-all">Status<select value={FRAUD_REVIEW_STATUSES.includes(general.fraudReviewStatus) ? general.fraudReviewStatus : "Under Review"} onChange={(event) => update("fraudReviewStatus", event.target.value)}>{FRAUD_REVIEW_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
      </> : <>
      {!fraudEmailType && <div className="stack-fields unpadded" style={{ alignSelf: "start" }}>
        {orderIdFields.map((value, index) => <div key={index} className="stack-fields unpadded">
          <label>{index === 0 ? "Order ID" : `Order ID ${index + 1}`}<input value={value} onChange={(event) => updateOrderIds(orderIdFields.map((id, i) => i === index ? event.target.value : id))}/></label>
          {index > 0 && <button type="button" className="secondary-button" onClick={() => updateOrderIds(orderIdFields.filter((_, i) => i !== index))}>Remove Order ID {index + 1}</button>}
        </div>)}
        <button type="button" className="secondary-button" onClick={() => updateOrderIds([...orderIdFields, ""])}>+ Add Order ID</button>
      </div>}
      <div className="stack-fields unpadded">
        <SkuPicker label="SKU" value={general.SKU || ""} onChange={value => updateSkus(value)} skus={MASTER_SKUS} hideChips/>
        {selectedSkus.length > 0 && <div className="filter-selection-list" aria-label="Selected SKU quantities">
          {selectedSkus.map(sku => <div className="filter-selection" key={sku}>
            <div className="sku-chip filter-sku-chip">
              <span className="filter-sku-details"><b>{sku}</b></span>
              <span className="filter-row-actions">
                <button type="button" aria-label={`Decrease ${sku}`} disabled={skuQuantity(sku) <= 1} onClick={() => updateSkus(general.SKU, sku, -1)}>−</button>
                <output aria-label={`${sku} quantity`}>{skuQuantity(sku)}</output>
                <button type="button" aria-label={`Increase ${sku}`} onClick={() => updateSkus(general.SKU, sku, 1)}>+</button>
                <button type="button" aria-label={`Remove ${sku}`} onClick={() => updateSkus(selectedSkus.filter(item => item !== sku).join(", "))}><Icon name="close" size={14}/></button>
              </span>
            </div>
          </div>)}
        </div>}
      </div>
      <SmartCaseExtraFields key={`${caseType}:${general.selectedTemplate || ""}:extras`} orderDate={general["Order Date"] || ""} claimNumber={general["Claim Number"] || ""} isUps={isUps} onChange={update}/>
      {isUpsLost && <label className="span-all">UPS Lost Subcategory (optional)<select value={UPS_LOST_SUBCATEGORIES.includes(general.upsLostSubcategory) ? general.upsLostSubcategory : ""} onChange={(event) => update("upsLostSubcategory", event.target.value)}><option value="">No subcategory selected</option>{UPS_LOST_SUBCATEGORIES.map((subcategory) => <option key={subcategory} value={subcategory}>{subcategory}</option>)}</select></label>}
      {isUps && <div className="span-all smart-case-outcome">
        <label>Customer Resolution<select value={customerResolution} onChange={(event) => {
          setEditedUpsEmail(null);
          setGeneral({ ...general, customerResolution: event.target.value, Resolution: "" });
          setOrder({ ...order, category: "UPS", reason: caseType === "UPS Lost Claim" ? "UPS | Lost | XXXXXX" : "UPS | Damaged | XXXXXX" });
        }}><option value="">Select refund or replacement…</option><option>Replacement</option><option>Refund</option></select></label>
        <small>Claim reason (Lost/Damaged) and customer resolution (Refund/Replacement) are independent.</small>
      </div>}
      <SmartCaseEntryField key={`${caseType}:${general.selectedTemplate || ""}:issue`} label="Issue" value={general.Issue || ""} onChange={(value) => update("Issue", value)} snippets={snippets.issues} placeholder="Describe this case…"/>
      {isHighRiskFlagged && <label className="span-all">Fraud Status<select value={FRAUD_REVIEW_STATUSES.includes(general.fraudReviewStatus) ? general.fraudReviewStatus : "Under Review"} onChange={(event) => update("fraudReviewStatus", event.target.value)}>{FRAUD_REVIEW_STATUSES.map(status => <option key={status} value={status}>{status}</option>)}</select></label>}
      {isReturn && isIncorrectFilter && returnEmailType !== "dissatisfiedReturnLabel" && <label className="span-all">Return Outcome<select value={["Refund", "Replacement"].includes(general.returnOutcome) ? general.returnOutcome : ""} onChange={(event) => update("returnOutcome", event.target.value)}><option value="">Select Refund or Replacement…</option><option>Refund</option><option>Replacement</option></select></label>}
      {isReturn && (isIncorrectFilter || returnEmailType === "refundProcessed") && <>
        <SmartCaseEntryField key={`${caseType}:${general.selectedTemplate || ""}:return-action`} label="Action Taken" value={general["Action Taken"] || ""} onChange={(value) => update("Action Taken", value)} snippets={returnEmailType === "refundProcessed" ? ["Attached Invoice", "Photos Sent"] : ["Photos Sent"]} rows={2} placeholder="Record only completed steps…"/>
      </>}
      {isWarranty && <>
        <SmartCaseEntryField key={`${caseType}:${general.selectedTemplate || ""}:warranty-action`} label="Action Taken" value={general["Action Taken"] || ""} onChange={(value) => update("Action Taken", value)} snippets={snippets.actions} placeholder="Record only the steps actually completed…"/>
      </>}
      {showTracking && <div className="stack-fields unpadded">
        {trackingNumberFields.map((value, index) => <div key={index} className="stack-fields unpadded">
          <label>{index === 0 ? "Tracking Number" : `Tracking Number ${index + 1}`}<input value={value} onChange={event => updateTrackingNumbers(trackingNumberFields.map((number, i) => i === index ? event.target.value : number))} placeholder="Enter tracking number"/></label>
          {index > 0 && <button type="button" className="secondary-button" onClick={() => updateTrackingNumbers(trackingNumberFields.filter((_, i) => i !== index))}>Remove Tracking Number {index + 1}</button>}
        </div>)}
        <button type="button" className="secondary-button" onClick={() => updateTrackingNumbers([...trackingNumberFields, ""])}>+ Add Tracking Number</button>
      </div>}
      {isUps && <>
        <label>Claim Status<select value={general["Claim Status"] || ""} onChange={(event) => update("Claim Status", event.target.value)}><option value="">Not specified</option>{CLAIM_STATUSES.map(status=><option key={status}>{status}</option>)}</select></label>
        <SmartCaseEntryField key={`${caseType}:${general.selectedTemplate || ""}:ups-action`} label="Action Taken" value={general["Action Taken"] || ""} onChange={(value) => update("Action Taken", value)} snippets={snippets.actions} rows={2} placeholder="Record what actually happened…"/>
      </>}
      <SmartCaseEntryField key={`${caseType}:${general.selectedTemplate || ""}:resolution:${customerResolution}`} label="Resolution" value={general.Resolution || ""} onChange={(value) => update("Resolution", value)} snippets={(!isUps || customerResolution) ? snippets.resolutions : []} placeholder={isUps && !customerResolution ? "Select Refund or Replacement above…" : "Record the actual outcome…"}/>
      {codeCategory && orderCode && <div className="span-all smart-code-panel">
        <div className="smart-code-heading"><strong>{isUps ? "Existing UPS Code" : "Order / Replacement Code"}</strong><small>Available when this case uses an existing code.</small></div>
        {!isUps && <label>Reason Code<select value={effectiveReason || ""} onChange={(event) => setOrder({ ...order, category: codeCategory, reason: event.target.value })}>{codes.map(([value]) => <option key={value} value={value}>{value.replaceAll("XXXXXX", general["Order ID"] || "XXXXXX")}</option>)}</select></label>}
        <label>Code<input readOnly value={codeText}/></label>
        {orderCode[1] && <label>Description<input readOnly value={orderCode[1]}/></label>}
        {codeCategory === "Amazon" && effectiveReason.includes("Stuck Order") && <p className="inline-notice"><Icon name="alert"/>For unfulfilled Medify Air MCF orders only. Cancel both corresponding orders first; ask a lead if unsure.</p>}
        {isUps && <p className="smart-code-advisory">This is the existing UPS code, not a separate replacement authorization. Continue your normal UPS claim and replacement process.</p>}
        <button type="button" className="secondary-button" onClick={() => copy("Order Code", codeText)}><Icon name="copy"/>Copy Code</button>
      </div>}
      </>}
    </div>
    {isUps && upsEmailType && <section className="fraud-email-panel ups-email-panel" aria-label="UPS customer email generator">
      <h3>{upsEmailType === "lostClaimIssued" ? "UPS Lost – Approved Claim Replacement Email" : upsEmailType === "damagedPhotosRequested" ? "UPS Damaged – Photo Request Email" : "UPS Damaged – Photos Received Replacement Email"}</h3>
      <p>{upsEmailType === "damagedPhotosRequested"
        ? "Send this only when you have requested photos for the damaged UPS shipment."
        : "For replacement confirmation, select Customer Resolution: Replacement and Processed replacement (or advance replacement) before copying. The fulfillment-priority sentence appears only if Priority fulfillment requested was recorded."}</p>
      <div className="fraud-email-fields">
        <label>Customer Name<input value={general["Customer Name"] || ""} onChange={(event) => update("Customer Name", event.target.value)} placeholder="Customer first name" autoComplete="off"/></label>
        {upsEmailType !== "damagedPhotosRequested" && <label>New Replacement Order Number<input value={general["Replacement Order ID"] || ""} onChange={(event) => update("Replacement Order ID", event.target.value)} placeholder="e.g. 811370"/></label>}
      </div>
      <label>Generated UPS Email<textarea rows="17" value={upsEmail} onChange={(event) => setEditedUpsEmail(event.target.value)} spellCheck="true"/></label>
      <EmailCopyChecklist label="UPS Email" missing={missingCaseEmailFields("ups", general)}/>
      <div className="fraud-email-actions">
        <button type="button" className="primary-button" disabled={!upsEmailCopyReady} onClick={() => copy("UPS Customer Email", upsEmail, false)}><Icon name="copy"/>Copy UPS Email</button>
        <button type="button" className="secondary-button" onClick={() => setEditedUpsEmail(null)}>Restore UPS Template</button>
      </div>
      <small>Customer name is required. Replacement emails also require a processed replacement and its new order number; never state a replacement or priority request that was not completed. Chat templates are pending for a later update.</small>
    </section>}
    {isReturn && returnEmailType && <section className="fraud-email-panel return-email-panel" aria-label="Return/refund email generator">
      <h3>{returnEmailType === "incorrectFilterLabel" ? "Incorrect Filter – Return Label Email" : returnEmailType === "dissatisfiedReturnLabel" ? "Not Satisfied – Return Label Email" : returnEmailType === "generalReturnLabel" ? "Return Label Email" : "Order Returned – Refund Processed Email"}</h3>
      <p>{returnEmailType === "incorrectFilterLabel"
        ? "This template is generated after Wrong Filter Received or Ordered Incorrect Filter and Sent RL for return are selected. Choose Refund or Replacement and enter the return tracking number."
        : returnEmailType === "dissatisfiedReturnLabel" ? "Return instructions for a customer who is not satisfied with their order. Enter the customer name and return tracking number." : returnEmailType === "generalReturnLabel" ? "Return label selected. Enter the customer name and tracking number to complete the email." : "Refund confirmation is available when the selected template confirms both warehouse receipt and a processed refund. Include the invoice sentence only if you actually attached the invoice."}</p>
      <label>Customer Name<input value={general["Customer Name"] || ""} onChange={(event) => update("Customer Name", event.target.value)} placeholder="Customer first name" autoComplete="off"/></label>
      <label>Generated Return / Refund Email<textarea rows="15" value={returnEmail} onChange={(event) => setEditedReturnEmail(event.target.value)} spellCheck="true"/></label>
      <EmailCopyChecklist label="Return / Refund Email" missing={missingCaseEmailFields("return", general)}/>
      <div className="fraud-email-actions">
        <button type="button" className="primary-button" disabled={!returnEmailCopyReady} onClick={() => copy("Return / Refund Email", returnEmail, false)}><Icon name="copy"/>Copy Return/Refund Email</button>
        <button type="button" className="secondary-button" onClick={() => setEditedReturnEmail(null)}>Restore Return Template</button>
      </div>
      <small>Enter the customer name to enable Copy Email. For return labels, enter the tracking number. Incorrect-filter returns also require Refund or Replacement. Confirm that the label, refund, photos, or invoice were actually sent or processed before copying. Copy Email does not send the message.</small>
    </section>}
    {isWarranty && <section className="fraud-email-panel warranty-reply-panel" aria-label="Warranty reply generator">
      <h3>Warranty Replacement Reply Generator</h3>
      <p>Generate a concise warranty reply. Video, troubleshooting, address updates and same-day fulfillment requests appear only when recorded in Action Taken.</p>
      <div className="fraud-email-fields">
        <label>Customer Name<input value={general["Customer Name"] || ""} onChange={(event) => update("Customer Name", event.target.value)} placeholder="Customer's first name"/></label>
        <SkuPicker label="Product Model" value={general["Product Model"] || ""} onChange={(value) => update("Product Model", value)} skus={MASTER_SKUS} placeholder="Search SKU or type a product model…" showSuggestionsOnFocus/>
        {warrantyProcessed && <label>Replacement Order Number<input value={general["Replacement Order ID"] || ""} onChange={(event) => update("Replacement Order ID", event.target.value)} placeholder="e.g. 811370"/></label>}
      </div>
      {warrantyAddressUpdated && <label>Updated Shipping Address<textarea className="warranty-address" rows="3" value={general["Updated Shipping Address"] || ""} onChange={(event) => update("Updated Shipping Address", event.target.value)} placeholder="Street address, apartment, city, state and ZIP"/></label>}
      <label>Generated Warranty Reply<textarea rows="17" value={warrantyReply} onChange={(event) => setEditedWarrantyReply(event.target.value)} spellCheck="true"/></label>
      <EmailCopyChecklist label="Warranty Email" missing={missingCaseEmailFields("warranty", general)}/>
      <div className="fraud-email-actions">
        <button type="button" className="primary-button" disabled={!warrantyCopyReady} onClick={() => copy("Warranty Replacement Email", warrantyReply, false)}><Icon name="copy"/>Copy Warranty Email</button>
        <button type="button" className="secondary-button" onClick={() => setEditedWarrantyReply(null)}>Restore Warranty Template</button>
      </div>
      <small>Enter a customer name to copy. If a replacement has been processed, the replacement order number is also required. Address details are required only when “Address updated” is selected. Review claims about shipping, returns and warranty before sending. Copy Email does not send the message.</small>
    </section>}
    {fraudEmailType && <section className="fraud-email-panel" aria-label="Fraud email composer">
      <h3>{fraudEmailType === "initial" ? "Initial fraud cancellation email" : "Repeat-order fraud follow-up email"}</h3>
      <p>Enter the recipient and the cancelled order number(s). Separate multiple orders with commas.</p>
      <div className="fraud-email-fields">
        <label>Customer Name<input value={fraudCustomerName} onChange={(event) => { setFraudCustomerName(event.target.value); setEditedEmail(null); }} placeholder="Ronald"/></label>
        <label>Order Number(s)<input value={fraudOrderNumbers} onChange={(event) => update("Order ID", event.target.value)} placeholder="730889, 730890"/></label>
      </div>
      <label>Email draft<textarea rows="15" value={fraudEmailBody} onChange={(event) => setEditedEmail(event.target.value)} spellCheck="true"/></label>
      <EmailCopyChecklist label="Fraud Email" missing={missingCaseEmailFields("fraud", general, fraudCustomerName)}/>
      <div className="fraud-email-actions">
        <button type="button" className="primary-button" disabled={!canCopyEmail} onClick={() => copy("Fraud Email", fraudEmailBody, false)}><Icon name="copy"/>Copy Email</button>
        <button type="button" className="secondary-button" onClick={() => setEditedEmail(null)}>Restore template</button>
      </div>
      <small>Review before sending. Copy Email only copies the message; it does not send anything. Changing the name or order numbers refreshes the draft.</small>
    </section>}
    <CardActions preview={text} onCopy={() => copy("Smart Case Notes", text)} onReset={reset}/>
  </ToolCard>;
}

function RecentMenu({ items, onCopy, onClose }) {
  const ref = useRef(null); const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const trigger = document.getElementById("recent-trigger");
    ref.current?.querySelector("button")?.focus();
    const outside = (event) => { if (!ref.current?.contains(event.target) && !trigger?.contains(event.target)) closeRef.current(); };
    const escape = (event) => { if (event.key === "Escape") { closeRef.current(); trigger?.focus(); } };
    document.addEventListener("pointerdown", outside); document.addEventListener("focusin", outside); document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("focusin", outside); document.removeEventListener("keydown", escape); };
  }, []);
  return <div id="recent-notes" ref={ref} role="dialog" aria-label="Recent utility notes" className="recent-menu">
    <header><div><strong>Recent utility notes</strong><small>Select a note to copy it again.</small></div><button className="icon-button" aria-label="Close recent notes" onClick={() => { onClose(); document.getElementById("recent-trigger")?.focus(); }}><Icon name="close"/></button></header>
    <div className="recent-items">{items.length ? items.map((item) => <button key={item.id} onClick={() => onCopy(item.title, item.text, false)}><span><b>{item.title}</b><small>{new Date(item.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</small></span><Icon name="copy"/></button>) : <p className="empty-state">Copy a utility note to find it here later.</p>}</div>
  </div>;
}

function WorkDesk({ state }) {
  const { call, setCall, followup, setFollowup, filter, setFilter, order, setOrder, claims, setClaims, general, setGeneral, agent, running, seconds, startTimer, stopTimer, newCall, copy, folds, setFolds, trackTool } = state;
  const callText = buildCallNote(call, agent);
  const currentType = CASE_TYPES.includes(general.caseType) ? general.caseType : "General Inquiry";
  const isUpsCase = currentType === "UPS Lost Claim" || currentType === "UPS Damaged Claim";
  const selectedCategory = CASE_CODE_CATEGORIES[currentType] || (isUpsCase && general.customerResolution === "Replacement" ? "UPS" : "");
  const defaultReason = currentType === "UPS Lost Claim" ? "UPS | Lost | XXXXXX"
    : currentType === "UPS Damaged Claim" ? "UPS | Damaged | XXXXXX"
    : ORDER_CODES[selectedCategory]?.[0]?.[0];
  const actualReason = selectedCategory === order.category && (ORDER_CODES[selectedCategory] || []).some(([code]) => code === order.reason)
    ? order.reason : defaultReason;
  const orderCode = (ORDER_CODES[selectedCategory] || []).find(([code]) => code === actualReason) || null;
  return <section className="workdesk-page" aria-label="WorkDesk">
    <h1 className="sr-only">WorkDesk</h1><nav className="jump-nav" aria-label="Jump to section">{[["tool-call", "Call Notes"], ["tool-filter", "Filter"], ["tool-claim", "UPS"], ["tool-general", "Cases"]].map(([id, label]) => <button type="button" key={id} aria-label={`Jump to ${label}`} onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" })}>{label}</button>)}</nav>
    <CallTimer running={running} seconds={seconds} onStart={startTimer} onStop={stopTimer} onNew={newCall}/>
    <div className="workspace-grid">
      <div className="work-column main-work-column"><CallNotes call={call} setCall={setCall} followup={followup} setFollowup={setFollowup} text={callText} copy={copy} reset={newCall} fold={folds.call} toggle={() => setFolds({ ...folds, call: !folds.call })} onUse={() => trackTool("Call Notes")}/><ClaimCard claims={claims} setClaims={setClaims} text={claims.map((claim, index) => buildClaimNote(claim, agent, claims.length > 1 ? index + 1 : undefined)).join("\n\n")} copy={copy} fold={folds.claim} toggle={() => setFolds({ ...folds, claim: !folds.claim })} onUse={() => trackTool("UPS Claim")}/></div>
      <div className="support-columns"><div className="support-grid">
        <div className="work-column"><FilterCard filter={filter} setFilter={setFilter} agent={agent} text={buildFilterNote(filter, agent)} copy={copy} fold={folds.filter} toggle={() => setFolds({ ...folds, filter: !folds.filter })} onUse={() => trackTool("Filter Club Subscription")}/></div>
        <div className="work-column"><SmartCaseCard order={order} setOrder={setOrder} general={general} setGeneral={setGeneral} text={buildSmartCaseNote(general, agent, orderCode)} copy={copy} fold={folds.general} toggle={() => setFolds({ ...folds, general: !folds.general })} onUse={() => trackTool("Smart Case Notes")}/></div>
      </div></div>
    </div>
  </section>;
}

function TrendChart({ points }) {
  const max = Math.max(...points.map((point) => point.value), 1);
  const coordinates = points.map((point, index) => `${(index / Math.max(points.length - 1, 1)) * 100},${88 - (point.value / max) * 72}`).join(" ");
  return <div className="trend-chart">
    <div className="trend-axis" aria-hidden="true"><span>{max}</span><span>0</span></div>
    <div className="trend-plot"><svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Call volume trend"><path className="trend-grid" d="M0 88H100M0 52H100M0 16H100"/><polyline className="trend-line" points={coordinates}/></svg>
      {points.map((point, index) => point.value > 0 && <button type="button" className="trend-point" key={point.label} style={{ left: `${(index / Math.max(points.length - 1, 1)) * 100}%`, top: `${88 - (point.value / max) * 72}%` }} aria-label={`${point.label}: ${point.value} calls`}><span>{point.label} · {point.value} calls</span></button>)}
      <ul className="sr-only" aria-label="Call volume data">{points.map(point => <li key={point.label}>{point.label}: {point.value} calls</li>)}</ul>
    </div><div className="trend-labels"><span>{points[0]?.label}</span><span>{points[Math.floor(points.length / 2)]?.label}</span><span>{points.at(-1)?.label}</span></div>
  </div>;
}

function ReportRow({ report, onCopy, onEdit, onDelete }) {
  const fields = report.fields || {}; const follow = followupState(report);
  return <details className="report-row"><summary>
    <span className="report-identity"><span className="report-avatar">{fields["Agent Initials"] || "?"}</span><span className="report-person"><b>{fields["Spoke With"] || "Unnamed caller"}</b><small>{fields["Name on the Account"] || "No account name"} · {fields["Order Num"] || "No order"}</small></span></span>
    <span className="report-tags"><span className="driver-pill">{report.callDriver || detectCallDriver(fields)}</span>{follow !== "none" && <span className={`followup-pill ${follow}`}>{follow === "today" ? "Due today" : follow === "overdue" ? "Overdue" : "Follow-up"}</span>}</span>
    <time className="report-time" dateTime={new Date(report.stop || report.start).toISOString()}>{new Date(report.stop || report.start).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time><strong className="report-duration">{formatDuration(report.seconds)}</strong><Icon name="chevron" className="record-chevron"/>
  </summary><div className="report-expanded">
    <div className="report-info-grid">{[["Order", fields["Order Num"]], ["Email", fields["Email Address"]], ["Contact", fields["Contact #"]], ["AC Call ID", fields["AC Call ID"]]].map(([label, value]) => <div key={label}><small>{label}</small><b>{value || "Not provided"}</b></div>)}</div>
    <div className="report-copy"><small>Reason for Calling</small><p>{fields["Reason for Calling"] || "Not provided"}</p><small>ACTION TAKEN</small><p>{fields["ACTION TAKEN"] || "Not provided"}</p>{report.followUpNeeded && <><small>Follow-up · {report.followUpDate || "No date"}</small><p>{report.followUpNote || "No note"}</p></>}</div>
    <div className="report-buttons"><button className="secondary-button" onClick={() => onCopy("Call Report", buildCallNote(fields, fields["Agent Initials"]), false)}><Icon name="copy"/>Copy</button><button className="secondary-button" onClick={() => onEdit(report)}><Icon name="edit"/>Edit</button><button className="danger-button" onClick={() => onDelete(report)}><Icon name="trash"/>Delete</button></div>
  </div></details>;
}

function EditReport({ report, onClose, onSave }) {
  const [minutes, setMinutes] = useState(String(Math.floor((report.seconds || 0) / 60))); const [seconds, setSeconds] = useState(String((report.seconds || 0) % 60)); const [followDate, setFollowDate] = useState(report.followUpDate || ""); const [followNote, setFollowNote] = useState(report.followUpNote || ""); const [needed, setNeeded] = useState(Boolean(report.followUpNeeded));
  const save = () => { const minuteValue = Math.max(0, Number(minutes) || 0); const secondValue = Math.min(59, Math.max(0, Number(seconds) || 0)); onSave({ seconds: minuteValue * 60 + secondValue, followUpNeeded: needed, followUpDate: followDate, followUpNote: followNote }); };
  return <Dialog title="Edit call report" eyebrow="Saved report" onClose={onClose} className="edit-modal" footer={<><button className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" onClick={save}>Save changes</button></>}>
    <p className="dialog-context">{report.fields?.["Spoke With"] || "Unnamed caller"}</p>
    <fieldset className="form-group"><legend>Call duration</legend><div className="duration-fields"><label>Minutes<input min="0" type="number" value={minutes} onChange={(event) => setMinutes(event.target.value)}/></label><label>Seconds<input min="0" max="59" type="number" value={seconds} onChange={(event) => setSeconds(event.target.value)} aria-describedby="seconds-hint"/></label></div><small id="seconds-hint" className="field-hint">Seconds: 0–59</small></fieldset>
    <div className={`followup-box ${needed ? "is-needed" : ""}`}><label className="check-label"><input type="checkbox" checked={needed} onChange={(event) => setNeeded(event.target.checked)}/><span>Follow-up needed</span></label>{needed && <div className="stack-fields unpadded"><label>Follow-up date<input type="date" value={followDate} onChange={(event) => setFollowDate(event.target.value)}/></label><label>Follow-up note<textarea rows="4" value={followNote} onChange={(event) => setFollowNote(event.target.value)}/></label></div>}</div>
  </Dialog>;
}

function Reports({ reports, copy, updateReport, deleteReport }) {
  const [period, setPeriod] = useState("Daily"); const [query, setQuery] = useState(""); const [driver, setDriver] = useState("All"); const [agent, setAgent] = useState("All"); const [follow, setFollow] = useState("All"); const [edit, setEdit] = useState(null);
  const initials = [...new Set(reports.map((item) => item.fields?.["Agent Initials"]).filter(Boolean))].sort(); const drivers = [...new Set(reports.map((item) => item.callDriver || detectCallDriver(item.fields)))].sort();
  const baseFiltered = reports.filter((report) => { const fields = report.fields || {}; const haystack = [fields["Spoke With"], fields["Name on the Account"], fields["Order Num"], fields["Email Address"], fields["AC Call ID"]].join(" ").toLowerCase(); const state = followupState(report); return (!query || haystack.includes(query.toLowerCase())) && (driver === "All" || (report.callDriver || detectCallDriver(fields)) === driver) && (agent === "All" || fields["Agent Initials"] === agent) && (follow === "All" || state === follow); });
  const periodBuckets = [...new Set(baseFiltered.map((report) => periodKey(report, period)))].sort((a, b) => b.localeCompare(a)); const selectedPeriod = periodBuckets[0] || ""; const periodReports = selectedPeriod ? baseFiltered.filter((report) => periodKey(report, period) === selectedPeriod) : []; const filtered = periodReports;
  const totalSeconds = periodReports.reduce((total, report) => total + (report.seconds || 0), 0); const topDriver = drivers.map((name) => [name, periodReports.filter((report) => (report.callDriver || detectCallDriver(report.fields)) === name).length]).sort((a, b) => b[1] - a[1])[0]?.[0] || "—"; const todayFollowups = periodReports.filter((report) => followupState(report) === "today").length;
  const grouped = periodReports.reduce((groups, report) => { const key = periodKey(report, period); (groups[key] ||= []).push(report); return groups; }, {});
  return <section className="reports-page" aria-label="Call Reports">
    <div className="analytics-heading"><div><p className="eyebrow">Reports</p><h1>Call Reports</h1><p>Review saved calls and keep follow-ups in view.</p></div><PeriodTabs period={period} setPeriod={setPeriod}/></div>
    <div className="period-context"><span><Icon name="calendar"/><strong>{period}</strong><span>{selectedPeriod || "No matching period"}</span></span><small>Latest matching period · filters apply to all metrics and records</small></div>
    <div className="report-kpis"><article><small>Total calls</small><b>{filtered.length}</b><span>in this period</span></article><article><small>Total duration</small><b>{formatDuration(totalSeconds)}</b><span>across saved calls</span></article><article><small>Average call</small><b>{formatDuration(filtered.length ? totalSeconds / filtered.length : 0)}</b><span>per saved call</span></article><article><small>Top call driver</small><b className="kpi-text">{filtered.length ? topDriver : "—"}</b><span>{todayFollowups} follow-up{todayFollowups === 1 ? "" : "s"} due today</span></article></div>
    <div className="report-analysis"><article className="trend-panel"><header><div><h2>Call volume</h2><p>Saved calls in this {period.toLowerCase()} view</p></div><span className="chart-key"><i/>Calls</span></header><TrendChart points={trendPoints(filtered, period)}/></article>
      <article className="followup-panel"><header><h2>Follow-ups</h2><span className="count-badge">{filtered.filter((item) => followupState(item) !== "none").length}</span></header><div className="followup-list">{filtered.filter((item) => followupState(item) !== "none").slice(0, 4).map((item) => <button key={item.id} className="followup-item" onClick={() => setEdit(item)} aria-label={`Edit follow-up for ${item.fields?.["Spoke With"] || "Unnamed caller"}`}><span className="followup-item-heading"><b>{item.fields?.["Spoke With"] || "Unnamed caller"}</b><span className={`followup-pill ${followupState(item)}`}>{followupState(item) === "today" ? "Due today" : followupState(item) === "overdue" ? "Overdue" : "Upcoming"}</span></span><small>{item.followUpDate || item.fields?.["Follow-up Date"] || "No date"} · {item.followUpNote || item.fields?.["Follow-up Note"] || "No note"}</small></button>)}{!filtered.some((item) => followupState(item) !== "none") && <p className="empty-state"><Icon name="calendar"/>No follow-ups in this view.</p>}</div>{filtered.filter((item) => followupState(item) !== "none").length > 4 && <p className="field-hint">Showing the first 4. Use the Follow-up filter to review all matching records.</p>}</article>
    </div>
    <div className="records-heading"><h2>Saved call reports</h2><span>{filtered.length} call{filtered.length === 1 ? "" : "s"}</span></div>
    <div className="report-controls"><label className="report-search-label">Search reports<div className="search-control"><Icon name="search"/><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name, account, order, email or AC Call ID…"/></div></label><label>Call driver<select value={driver} onChange={(event) => setDriver(event.target.value)}><option value="All">All call drivers</option>{drivers.map((value) => <option key={value}>{value}</option>)}</select></label><label>Agent initials<select value={agent} onChange={(event) => setAgent(event.target.value)}><option value="All">All agents</option>{initials.map((value) => <option key={value}>{value}</option>)}</select></label><label>Follow-up<select value={follow} onChange={(event) => setFollow(event.target.value)}><option value="All">All follow-ups</option><option value="today">Due today</option><option value="overdue">Overdue</option><option value="upcoming">Upcoming</option></select></label></div>
    <div className="report-table"><header aria-hidden="true"><span>Caller &amp; account</span><span>Driver &amp; follow-up</span><span>Saved at</span><span>Duration</span><span/></header>{Object.entries(grouped).sort(([a], [b]) => b.localeCompare(a)).map(([key, rows]) => <section key={key} className="report-period"><h2>{key}<small>{rows.length} call{rows.length === 1 ? "" : "s"}</small></h2>{rows.map((report) => <ReportRow key={report.id} report={report} onCopy={copy} onEdit={setEdit} onDelete={deleteReport}/>)}</section>)}{!filtered.length && <div className="empty-state"><Icon name="note" size={26}/><strong>{reports.length ? "No matching call reports" : "No saved calls yet"}</strong><p>{reports.length ? "Try another search or filter." : "In WorkDesk, start the timer, then choose Stop & Save to create a report."}</p></div>}</div>
    {edit && <EditReport report={edit} onClose={() => setEdit(null)} onSave={(fields) => { updateReport(edit, fields); setEdit(null); }}/>}
  </section>;
}

function Drivers({ reports }) {
  const [period, setPeriod] = useState("Monthly"); const groups = reports.reduce((result, report) => { const key = periodKey(report, period); (result[key] ||= []).push(report); return result; }, {});
  return <section className="drivers-page"><div className="analytics-heading"><div><p className="eyebrow">Call insights</p><h1>Call Drivers</h1><p>Detected from Reason for Calling and ACTION TAKEN when a call is saved.</p></div><PeriodTabs period={period} setPeriod={setPeriod} label="Call driver period"/></div>{Object.entries(groups).sort(([a], [b]) => b.localeCompare(a)).map(([key, rows]) => { const drivers = rows.reduce((result, report) => { const name = report.callDriver || detectCallDriver(report.fields); (result[name] ||= []).push(report); return result; }, {}); const max = Math.max(...Object.values(drivers).map((items) => items.length), 1); return <section className="driver-panel" key={key}><header><h2>{key}</h2><span className="count-badge">{rows.length} calls</span></header>{Object.entries(drivers).sort(([, a], [, b]) => b.length - a.length).map(([name, items]) => <div className="driver-bar" key={name}><div><b>{name}</b><small>{items.length} call{items.length === 1 ? "" : "s"} · {formatDuration(items.reduce((total, item) => total + item.seconds, 0))}</small></div><span><i style={{ width: `${(items.length / max) * 100}%` }}/><b>{items.length}</b></span></div>)}</section>; })}{!reports.length && <p className="empty-state">Call driver insights appear after you save a call.</p>}</section>;
}

function AdminUsage({ reports, presence, initials }) {
  const [period, setPeriod] = useState("Monthly");
  const [selectedInitial, setSelectedInitial] = useState("All");
  const buckets = reports.reduce((all, report) => { const key = periodKey(report, period); (all[key] ||= []).push(report); return all; }, {});
  const selected = Object.keys(buckets).sort().at(-1); const rows = buckets[selected] || [];
  const agents = initials.map((item) => item.initials).filter(Boolean).map((initial) => { const own = rows.filter((report) => (report.fields?.["Agent Initials"] || "Unknown") === initial); return { initial, calls: own.length, seconds: own.reduce((sum, report) => sum + (report.seconds || 0), 0), latest: Math.max(0, ...own.map((report) => report.stop || report.start || 0)) }; }).sort((a,b) => b.seconds - a.seconds);
  const visibleAgents = selectedInitial === "All" ? agents : agents.filter((item) => item.initial === selectedInitial);
  const total = rows.reduce((sum, item) => sum + (item.seconds || 0), 0);
  const online = (initial) => presence.some((item) => item.initials === initial && Date.now() - new Date(item.last_seen).getTime() < 90000);
  return <section className="reports-page"><div className="analytics-heading"><div><p className="eyebrow">JA PRIVATE ADMIN</p><h1>Usage Reports</h1><p>All users, live login status, and per-user reports.</p></div><PeriodTabs period={period} setPeriod={setPeriod} label="Usage report period"/></div><div className="report-controls"><label>View user<select value={selectedInitial} onChange={(event) => setSelectedInitial(event.target.value)}><option value="All">All users</option>{initials.map((item) => <option key={item.initials}>{item.initials}</option>)}</select></label></div><div className="report-kpis"><article><small>Total saved calls</small><b>{rows.length}</b><span>{selected || "No activity yet"}</span></article><article><small>Total call time</small><b>{formatDuration(total)}</b><span>across all users</span></article><article><small>Active now</small><b>{presence.filter((item) => Date.now() - new Date(item.last_seen).getTime() < 90000).length}</b><span>website open and logged in</span></article><article><small>Most active</small><b className="kpi-text">{agents[0]?.initial || "—"}</b><span>{agents[0] ? formatDuration(agents[0].seconds) : "No activity yet"}</span></article></div><div className="report-table"><header><span>User</span><span>Status</span><span>Saved calls</span><span>Call time</span><span>Last saved activity</span></header>{visibleAgents.map((item) => <section className="report-period" key={item.initial}><div className="report-row"><span className="report-avatar">{item.initial}</span><b>{item.initial}</b><span className={online(item.initial) ? "status-active" : "status-inactive"}>{online(item.initial) ? "Active now" : "Offline"}</span><span>{item.calls}</span><strong>{formatDuration(item.seconds)}</strong><small>{item.latest ? new Date(item.latest).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "No saved activity"}</small></div></section>)}</div></section>;
}

void AdminUsage;

function WebsiteUsage({ presence, initials, usageSessions, usageHealth, currentInitial, onRefresh }) {
  const [period, setPeriod] = useState("Monthly"); const [selectedInitial, setSelectedInitial] = useState("All"); const { selected, rows } = summarizeUsage(usageSessions, initials, period); const visible = selectedInitial === "All" ? rows : rows.filter((row) => row.initial === selectedInitial); const selectedRow = rows.find((row) => row.initial === selectedInitial); const readable = (value) => value ? new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "No activity";
  const heartbeatRecent = (initial) => initial === currentInitial && usageHealth.lastHeartbeat && Date.now() - new Date(usageHealth.lastHeartbeat).getTime() < ACTIVE_NOW_MS;
  const online = (initial) => heartbeatRecent(initial) || presence.some((row) => row.initials === initial && Date.now() - new Date(row.last_seen).getTime() < ACTIVE_NOW_MS);
  const status = (initial) => online(initial) ? "Active now" : usageHealth.presenceError ? "Unknown" : "Offline";
  const trackingIssue = usageHealth.sessionsError || usageHealth.heartbeatError;
  const activeTime = (row) => trackingIssue && !row.sessions ? "Unavailable" : formatDuration(row.activeSeconds);
  const sessionCount = (row) => trackingIssue && !row.sessions ? "—" : row.sessions;
  return <section className="reports-page"><div className="analytics-heading"><div><p className="eyebrow">JA PRIVATE ADMIN</p><h1>Website Usage Reports</h1><p>Includes users who only use WorkDesk tools and never save a Call Note.</p></div><div className="usage-heading-actions"><PeriodTabs period={period} setPeriod={setPeriod} label="Usage report period"/><button type="button" className="outline-button" onClick={onRefresh}>Refresh now</button></div></div>
    <div className={trackingIssue || usageHealth.presenceError ? "inline-notice" : "settings-message"} role="status"><Icon name={trackingIssue || usageHealth.presenceError ? "alert" : "check"}/><span><b>{trackingIssue || usageHealth.presenceError ? "Tracking needs attention." : "Tracking healthy."}</b> {trackingIssue ? `Website usage is not being collected reliably: ${trackingIssue}` : usageHealth.presenceError ? `Live presence could not be read: ${usageHealth.presenceError}` : "Heartbeat and reporting reads are responding normally."}</span></div>
    <p className="quiet">Session-based website usage was introduced on Sep 16, 2026. Activity before that date cannot be reconstructed from this tracker.</p>
    <div className="report-controls"><label>View user<select value={selectedInitial} onChange={(event) => setSelectedInitial(event.target.value)}><option value="All">All users</option>{initials.map((item) => <option key={item.initials}>{item.initials}</option>)}</select></label></div><div className="period-context"><span><strong>{period}</strong><span>{selected || "No activity yet"}</span></span><small>Active time requires a visible tab and recent interaction.</small></div><div className="usage-table"><header><span>User</span><span>First open</span><span>Last activity</span><span>Last seen</span><span>Active time</span><span>Sessions</span><span>Most used tool</span><span>Last tool</span><span>Status</span></header>{visible.map((row) => <section className="usage-row" key={row.initial}><span className="report-avatar">{row.initial}</span><b>{row.initial}</b><small>{readable(row.firstOpened)}</small><small>{readable(row.lastActivity)}</small><small>{readable(row.lastSeen)}</small><strong>{activeTime(row)}</strong><span>{sessionCount(row)}</span><span>{row.mostUsedTool}</span><span>{row.lastToolUsed}</span><span className={online(row.initial) ? "status-active" : "status-inactive"}>{status(row.initial)}</span></section>)}</div>{selectedRow && <section className="usage-detail"><h2>{selectedRow.initial} — {period}</h2><div className="usage-summary"><span><small>First opened</small><b>{readable(selectedRow.firstOpened)}</b></span><span><small>Last active</small><b>{readable(selectedRow.lastActivity)}</b></span><span><small>Active time</small><b>{activeTime(selectedRow)}</b></span><span><small>Sessions</small><b>{sessionCount(selectedRow)}</b></span></div><h3>Tool usage</h3>{USAGE_TOOLS.map((tool) => <div className="usage-tool" key={tool}><span>{tool}</span><b>{trackingIssue && !selectedRow.sessions ? "—" : selectedRow.toolCounts[tool]}</b></div>)}</section>}</section>;
}

function ResetPasswordDialog({ user, onClose }) {
  const [temporaryPassword, setTemporaryPassword] = useState(""); const [confirmation, setConfirmation] = useState(""); const [error, setError] = useState(""); const [pending, setPending] = useState(false); const [success, setSuccess] = useState(false);
  const reset = async () => { if (temporaryPassword.length < 8) return setError("Temporary password must be at least 8 characters."); if (temporaryPassword !== confirmation) return setError("Temporary passwords must match."); setPending(true); setError(""); const { error: resetError } = await supabase.functions.invoke("manage-account", { body: { action: "reset_password", target_user_id: user.id, password: temporaryPassword } }); setPending(false); if (resetError) return setError(resetError.message); setSuccess(true); };
  return <Dialog title={`Reset password for ${user.initials}`} eyebrow="User account" onClose={onClose} className="edit-modal" footer={<><button className="secondary-button" onClick={onClose} disabled={pending}>Cancel</button><button className="primary-button" onClick={reset} disabled={pending || success}>{pending ? "Resetting…" : "Reset password"}</button></>}><p>Set a temporary password for <b>{user.username}</b>. The current password is never shown.</p><div className="stack-fields"><label>New temporary password<input type="password" minLength="8" value={temporaryPassword} onChange={(event) => setTemporaryPassword(event.target.value)} autoComplete="new-password"/></label><label>Confirm temporary password<input type="password" minLength="8" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} autoComplete="new-password"/></label></div>{error && <p className="auth-error" role="alert">{error}</p>}{success && <p className="settings-message" role="status">Password reset successfully. Give this temporary password to the user and ask them to change it after signing in.</p>}</Dialog>;
}

function Settings({ profile, setProfile, initials, setInitials, close, toast }) {
  const [newInitial, setNewInitial] = useState(""); const [code, setCode] = useState(""); const [assigned, setAssigned] = useState("JA"); const [invites, setInvites] = useState([]); const [users, setUsers] = useState([]); const [message, setMessage] = useState(""); const [username, setUsername] = useState(profile.username || ""); const [password, setPassword] = useState(""); const [renames, setRenames] = useState({}); const [resetUser, setResetUser] = useState(null);
  const active = initials.filter((item) => item.active).map((item) => item.initials);
  const isCreator = profile.initials === "JA" && profile.role === "creator";
  useEffect(() => { if (!isCreator) return; supabase.from("medify_invite_codes").select("id,code_value,assigned_initials,used_at,revoked_at,deactivated_at,created_at").order("created_at", { ascending: false }).then(({ data }) => setInvites(data || [])); supabase.from("medify_profiles").select("id,username,initials,role,is_active").order("initials").then(({ data, error }) => { if (!error) setUsers(data || []); }); }, [isCreator]);
  const show = (value) => { setMessage(value); toast(value); }; const saveAccount = async () => { const next = username.trim().toLowerCase(); if (!/^[a-z0-9_]{3,24}$/.test(next)) return show("Use 3-24 lowercase letters, numbers, or underscores."); if (password && password.length < 8) return show("Password must be at least 8 characters."); if (next === profile.username && !password) return show("Enter a new username or password."); const { data, error } = await supabase.functions.invoke("manage-account", { body: { action: "update-self", username: next, ...(password ? { password } : {}) } }); if (error) return show(error.message); if (!data?.profile) return show("Account update did not return a confirmed profile."); setProfile(data.profile); setUsername(data.profile.username); setPassword(""); show("Account details updated."); };
  const passwordResetSucceeded = () => {};
  const renameUser = async (user) => { const next = (renames[user.id] ?? user.username).trim().toLowerCase(); if (!/^[a-z0-9_]{3,24}$/.test(next)) return show("Use 3-24 lowercase letters, numbers, or underscores."); if (next === user.username) return show("Enter a new username before saving."); if (!window.confirm(`Rename ${user.initials} to ${next}?`)) return; const { data, error } = await supabase.functions.invoke("manage-account", { body: { action: "rename-user", target_user_id: user.id, username: next } }); if (error) return show(error.message); if (!data?.profile) return show("Username change did not return a confirmed profile."); setUsers(users.map((item) => item.id === user.id ? data.profile : item)); setRenames({ ...renames, [user.id]: undefined }); show(`${user.initials} username updated.`); };
  const addInitial = async () => { const value = newInitial.trim().toUpperCase(); if (!/^[A-Z0-9]{1,4}$/.test(value)) return show("Use 1–4 letters or numbers only."); const { error } = await supabase.rpc("medify_add_agent_initial", { p_initials: value }); if (error) return show(error.message); setInitials([...initials, { initials: value, active: true }].sort((a, b) => a.initials.localeCompare(b.initials))); setNewInitial(""); show(`${value} added.`); };
  const setActive = async (item) => { const { error } = await supabase.rpc("medify_set_agent_initial_active", { p_initials: item.initials, p_active: !item.active }); if (error) return show(error.message); setInitials(initials.map((row) => row.initials === item.initials ? { ...row, active: !row.active } : row)); };
  const deleteInitial = async (initial) => { if (!window.confirm(`Delete ${initial}? This cannot remove users or historical reports.`)) return; const { error } = await supabase.rpc("medify_delete_agent_initial", { p_initials: initial }); if (error) return show(error.message); setInitials(initials.filter((item) => item.initials !== initial)); show(`${initial} deleted.`); };
  const createInvite = async () => { if (code.trim().length < 8) return show("Use an access code with at least 8 characters."); const { data, error } = await supabase.rpc("medify_create_invite", { p_code: code.trim(), p_initials: assigned }); if (error) return show(error.message); setInvites([{ id: data, code_value: code.trim(), assigned_initials: assigned, created_at: new Date().toISOString() }, ...invites]); setCode(""); show("One-time access code created."); };
  const inviteAction = async (id, action) => { const { error } = await supabase.rpc(action, { p_id: id }); if (error) return show(error.message); const field = action === "medify_revoke_invite" ? "revoked_at" : action === "medify_deactivate_invite" ? "deactivated_at" : "deleted"; setInvites(invites.filter((item) => field !== "deleted" || item.id !== id).map((item) => item.id === id ? { ...item, [field]: new Date().toISOString() } : item)); show("Access code updated."); };
  return <><Dialog title="Workspace settings" eyebrow="Personal Notes" onClose={close} className="settings-drawer"><section><h3>Account</h3><p>Signed in as <b>{profile.initials}</b>. Your username is <b>{profile.username}</b>.</p><div className="stack-fields"><label>Username<input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username"/></label><label>New password<input type="password" minLength="8" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Leave blank to keep current" autoComplete="new-password"/><small className="field-hint">At least 8 characters</small></label><button className="primary-button" onClick={saveAccount}>Save account changes</button></div>{message && <p role="status" className="settings-message">{message}</p>}<button className="secondary-button" onClick={() => supabase.auth.signOut()}>Sign out</button></section>{isCreator && <section className="team-settings"><h3>Team Management</h3><p>Creator-only controls for access codes and agent initials.</p><div className="settings-block"><h4>User accounts</h4><p>All registered users. Passwords are never shown here. A user must complete a password reset if needed.</p>{users.map((user) => <div className="initial-item" key={user.id}><b>{user.initials}{user.id === profile.id ? " (you)" : ""}</b><span>{user.username}</span><span>{user.role}</span><span className={user.is_active ? "status-active" : "status-inactive"}>{user.is_active ? "Active" : "Inactive"}</span>{user.id !== profile.id && <><input aria-label={`Username for ${user.initials}`} value={renames[user.id] ?? user.username} onChange={(event) => setRenames({ ...renames, [user.id]: event.target.value })}/><button className="text-button" onClick={() => renameUser(user)}>Save username</button><button className="secondary-button" onClick={() => setResetUser(user)}>Reset password</button></>}<small>Password reset needed</small></div>)}</div><div className="settings-block"><h4>Agent Initials</h4>{initials.map((item) => <div className="initial-item" key={item.initials}><b>{item.initials}</b><span className={item.active ? "status-active" : "status-inactive"}>{item.active ? "Active" : "Inactive"}</span>{item.initials !== "JA" && <><button className="text-button" onClick={() => setActive(item)}>{item.active ? "Deactivate" : "Activate"}</button><button className="danger-button" onClick={() => deleteInitial(item.initials)}>Delete</button></>}</div>)}<div className="inline-add"><input aria-label="New agent initials" maxLength="4" value={newInitial} onChange={(event) => setNewInitial(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="CJ"/><button className="outline-button" onClick={addInitial}><Icon name="plus"/>Add Initials</button></div></div><div className="settings-block"><h4>New access code</h4><label>Private code<input value={code} onChange={(event) => setCode(event.target.value)} placeholder="At least 8 characters"/></label><label>Assign initials<select value={assigned} onChange={(event) => setAssigned(event.target.value)}>{active.map((value) => <option key={value}>{value}</option>)}</select></label><button className="primary-button" onClick={createInvite}>Create one-time code</button></div><div className="settings-block"><h4>Access codes</h4>{invites.map((item) => <div className="invite-item" key={item.id}><span><b>{item.used_at ? "Used" : item.revoked_at ? "Revoked" : item.deactivated_at ? "Deactivated" : "Active"}</b><small>{item.assigned_initials || "--"} - {item.code_value || "Code hidden"}</small></span><div>{!item.used_at && !item.revoked_at && !item.deactivated_at && <><button className="text-button" onClick={() => inviteAction(item.id, "medify_deactivate_invite")}>Deactivate</button><button className="text-button" onClick={() => inviteAction(item.id, "medify_revoke_invite")}>Revoke</button></>}<button className="danger-button" onClick={() => { if (window.confirm("Delete this access code?")) inviteAction(item.id, "medify_delete_invite"); }}>Delete</button></div></div>)}{!invites.length && <p className="quiet">No access codes created yet.</p>}</div></section>}</Dialog>{resetUser && <ResetPasswordDialog user={resetUser} onClose={() => setResetUser(null)} onSuccess={passwordResetSucceeded}/>}</>;
  /*
  return <Dialog title="Workspace settings" eyebrow="Personal Notes" onClose={close} className="settings-drawer"><section><h3>Account</h3><p>Signed in as <b>{profile.initials}</b></p><div className="stack-fields"><label>Username<input value={username} onChange={(event) => setUsername(event.target.value)} autoComplete="username"/></label><label>New password<input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Leave blank to keep current" autoComplete="new-password"/></label><button className="primary-button" onClick={saveAccount}>Save account changes</button></div><button className="secondary-button" onClick={() => supabase.auth.signOut()}>Sign out</button></section>{profile.role === "creator" && <section className="team-settings"><h3>Team Management</h3><p>Creator-only controls for access codes and agent initials.</p><div className="settings-block"><h4>Agent Initials</h4>{initials.map((item) => <div className="initial-item" key={item.initials}><b>{item.initials}</b><span className={item.active ? "status-active" : "status-inactive"}>{item.active ? "Active" : "Inactive"}</span>{item.initials !== "JA" && <><button className="text-button" onClick={() => setActive(item)}>{item.active ? "Deactivate" : "Activate"}</button><button className="danger-button" onClick={() => deleteInitial(item.initials)}>Delete</button></>}</div>)}<div className="inline-add"><input aria-label="New agent initials" maxLength="4" value={newInitial} onChange={(event) => setNewInitial(event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="CJ"/><button className="outline-button" onClick={addInitial}><Icon name="plus"/>Add Initials</button></div></div><div className="settings-block"><h4>New access code</h4><label>Private code<input value={code} onChange={(event) => setCode(event.target.value)} placeholder="At least 8 characters"/></label><label>Assign initials<select value={assigned} onChange={(event) => setAssigned(event.target.value)}>{active.map((value) => <option key={value}>{value}</option>)}</select></label><button className="primary-button" onClick={createInvite}>Create one-time code</button></div>{message && <p role="status" className="settings-message">{message}</p>}<div className="settings-block"><h4>Access codes</h4>{invites.map((item) => <div className="invite-item" key={item.id}><span><b>{item.used_at ? "Used" : item.revoked_at ? "Revoked" : item.deactivated_at ? "Deactivated" : "Active"}</b><small>{item.assigned_initials || "—"} · {item.code_value || "Code hidden"}</small></span><div>{!item.used_at && !item.revoked_at && !item.deactivated_at && <><button className="text-button" onClick={() => inviteAction(item.id, "medify_deactivate_invite")}>Deactivate</button><button className="text-button" onClick={() => inviteAction(item.id, "medify_revoke_invite")}>Revoke</button></>}<button className="danger-button" onClick={() => { if (window.confirm("Delete this access code?")) inviteAction(item.id, "medify_delete_invite"); }}>Delete</button></div></div>)}{!invites.length && <p className="quiet">No access codes created yet.</p>}</div></section>}</Dialog>;
  */
}

function AuthScreen({ auth, setAuth, mode, setMode, error, onSubmit, initials }) {
  const [pending, setPending] = useState(false);
  return <main className="auth-page"><section className="auth-card">
    <header className="auth-brand"><img src={`${import.meta.env.BASE_URL}personal-notes-avatar.png`} alt="Personal Notes avatar"/><div><strong>Personal Notes</strong><span>Support workspace</span></div></header>
    <div className="auth-content"><p className="eyebrow">{mode === "login" ? "Welcome back" : "Account activation"}</p><h1>{mode === "login" ? "Sign in to your workspace" : "Set up your workspace"}</h1><p>{mode === "login" ? "Access your support tools and saved call reports." : "Use your one-time access code and assigned initials to activate your account."}</p>
      <form onSubmit={async (event) => { setPending(true); try { await onSubmit(event); } finally { setPending(false); } }} aria-busy={pending}>
        <label>Username<input required autoComplete="username" autoCapitalize="none" spellCheck="false" value={auth.username} onChange={(event) => setAuth({ ...auth, username: event.target.value })}/></label>
        <label>PIN / passcode<input required minLength="8" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} aria-describedby="passcode-hint" value={auth.password} onChange={(event) => setAuth({ ...auth, password: event.target.value })}/></label><small id="passcode-hint" className="field-hint">At least 8 characters</small>
        {mode === "activate" && <><label>One-time access code<input required autoComplete="off" value={auth.code} onChange={(event) => setAuth({ ...auth, code: event.target.value })}/></label><label>Assigned initials<select value={auth.initials} onChange={(event) => setAuth({ ...auth, initials: event.target.value })}>{initials.map((value) => <option key={value}>{value}</option>)}</select></label></>}
        {error && <p className="auth-error" role="alert"><Icon name="alert"/>{error}</p>}
        <button className="primary-button" disabled={pending}>{pending ? (mode === "login" ? "Signing in…" : "Activating…") : (mode === "login" ? "Sign in" : "Activate account")}</button>
      </form><button className="text-button auth-switch" disabled={pending} onClick={() => setMode(mode === "login" ? "activate" : "login")}>{mode === "login" ? "I have an access code" : "Already activated? Sign in"}</button>
    </div>
  </section></main>;
}

export default function App() {
  const [session, setSession] = useState(null); const [profile, setProfile] = useState(null); const [loading, setLoading] = useState(true); const [view, setView] = useState("workdesk"); const [settingsOpen, setSettingsOpen] = useState(false); const [recentOpen, setRecentOpen] = useState(false); const [toast, setToast] = useState(""); const [motionMode, setMotionMode] = useState(() => readStorage("medify-motion-mode", "full") === "calm" ? "calm" : "full"); const [copyFx, setCopyFx] = useState(0); const [authError, setAuthError] = useState(""); const [mode, setMode] = useState("login"); const [auth, setAuth] = useState({ username: "", password: "", code: "", initials: "JA" });
  const [initials, setInitials] = useState([{ initials: "JA", active: true }]); const [reports, setReports] = useState(() => readStorage("medify-call-reports", [])); const [presence, setPresence] = useState([]); const [usageSessions, setUsageSessions] = useState([]); const [usageRefresh, setUsageRefresh] = useState(0); const [usageHealth, setUsageHealth] = useState({ heartbeatError: "", presenceError: "", sessionsError: "", lastHeartbeat: null, lastRead: null }); const [recent, setRecent] = useState(() => readStorage("medify-workdesk-recent", [])); const [call, setCall] = useState(() => readStorage("medify-active-call-draft", {}).fields || BLANK_CALL); const [followup, setFollowup] = useState(() => readStorage("medify-active-call-draft", {}).followup || { needed: false, date: "", note: "" }); const [startedAt, setStartedAt] = useState(() => readStorage("medify-active-call-draft", {}).startedAt || null); const [now, setNow] = useState(Date.now());
  const lastInteraction = useRef(Date.now()); const lastUsageWrite = useRef(0); const lastToolUse = useRef({}); const usageSessionKey = useRef(null); const usageSessionDay = useRef(""); const viewRef = useRef(view);
  const [filter, setFilter] = useState(() => readStorage("medify-workdesk-filter-draft", blankFilter)); const [order, setOrder] = useState(() => readStorage("medify-workdesk-order-draft", blankOrder)); const [claims, setClaims] = useState(() => { const saved = readStorage("medify-workdesk-claim-draft", blankClaim); return Array.isArray(saved) ? saved : [saved]; }); const [general, setGeneral] = useState(() => readStorage("medify-workdesk-general-draft", BLANK_CASE)); const [folds, setFolds] = useState({ call: true, filter: true, order: true, claim: true, general: true });
  useEffect(() => { document.documentElement.dataset.motion = motionMode; localStorage.setItem("medify-motion-mode", JSON.stringify(motionMode)); return () => { delete document.documentElement.dataset.motion; }; }, [motionMode]);
  const agent = profile?.initials || "JA"; const running = Boolean(startedAt); const seconds = running ? Math.floor((now - startedAt) / 1000) : 0; const activeInitials = initials.filter((item) => item.active).map((item) => item.initials);
  useEffect(() => { supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false); }); const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => { setSession(nextSession); if (!nextSession) setProfile(null); }); return () => subscription.unsubscribe(); }, []);
  useEffect(() => { supabase.from("medify_agent_initials").select("initials,active").order("initials").then(({ data, error }) => { if (!error && data?.length) setInitials(data); }); }, []);
  useEffect(() => { if (!session?.user?.id) return; supabase.from("medify_profiles").select("*").eq("id", session.user.id).single().then(({ data, error }) => { if (error) setAuthError("Your account has not been activated with a valid access code yet."); else setProfile(data); }); }, [session]);
  useEffect(() => { if (!profile?.id) return; supabase.from("medify_call_reports").select("*").order("stopped_at", { ascending: false }).then(({ data, error }) => { if (!error) setReports((data || []).map((item) => ({ id: item.id, remote: true, start: new Date(item.started_at).getTime(), stop: new Date(item.stopped_at).getTime(), seconds: item.duration_seconds, fields: item.note_fields || {}, callDriver: item.call_driver, followUpNeeded: item.follow_up_needed ?? item.note_fields?.["Follow-up Needed"] === "Yes", followUpDate: item.follow_up_date ?? item.note_fields?.["Follow-up Date"] ?? "", followUpNote: item.follow_up_note ?? item.note_fields?.["Follow-up Note"] ?? "" }))); }); }, [profile]);
  useEffect(() => { viewRef.current = view; }, [view]);
  const ensureUsageSession = useCallback(() => {
    const day = usageDayKey();
    if (!usageSessionKey.current || usageSessionDay.current !== day) {
      const previous = usageSessionKey.current;
      if (previous) supabase.rpc("medify_end_usage_session", { p_session_key: previous });
      usageSessionKey.current = crypto.randomUUID();
      usageSessionDay.current = day;
      lastUsageWrite.current = 0;
      lastToolUse.current = {};
    }
    return usageSessionKey.current;
  }, []);
  const sendUsageHeartbeat = useCallback(async ({ sessionKey, active, tool = null }) => {
    if (!profile?.id || !sessionKey) return;
    const sentAt = new Date().toISOString();
    const { error } = await supabase.rpc("medify_usage_heartbeat", { p_session_key: sessionKey, p_active: active, p_tool: usageTrackingTool(tool), p_view: viewRef.current });
    if (!error) { setUsageHealth((state) => ({ ...state, heartbeatError: "", lastHeartbeat: sentAt })); return; }
    const { error: fallbackError } = await supabase.from("medify_user_presence").upsert({ user_id: profile.id, last_seen: sentAt, active_view: viewRef.current });
    setUsageHealth((state) => ({ ...state, heartbeatError: error.message || "Usage heartbeat failed.", lastHeartbeat: fallbackError ? state.lastHeartbeat : sentAt, presenceError: fallbackError ? (fallbackError.message || "Presence fallback failed.") : state.presenceError }));
  }, [profile?.id]);
  const recordUsage = (tool, force = false) => { if (!profile?.id) return; const sessionKey = ensureUsageSession(); const current = Date.now(); lastInteraction.current = current; if (tool && USAGE_TOOLS.includes(tool)) { if (!force && current - (lastToolUse.current[tool] || 0) < 5000) return; lastToolUse.current[tool] = current; } else if (!force && current - lastUsageWrite.current < 15000) return; lastUsageWrite.current = current; void sendUsageHeartbeat({ sessionKey, active: true, tool: tool || null }); };
  useEffect(() => { if (!profile?.id) return; const previousSession = usageSessionKey.current; if (previousSession) supabase.rpc("medify_end_usage_session", { p_session_key: previousSession }); usageSessionKey.current = null; usageSessionDay.current = ""; const heartbeat = () => { if (!document.hidden) { const sessionKey = ensureUsageSession(); void sendUsageHeartbeat({ sessionKey, active: isUsageActive({ lastInteraction: lastInteraction.current }) }); } }; const activity = () => { lastInteraction.current = Date.now(); }; heartbeat(); ["pointerdown", "keydown", "input", "touchstart"].forEach((event) => document.addEventListener(event, activity, { passive: true })); document.addEventListener("visibilitychange", heartbeat); const timer = setInterval(heartbeat, HEARTBEAT_MS); return () => { clearInterval(timer); ["pointerdown", "keydown", "input", "touchstart"].forEach((event) => document.removeEventListener(event, activity)); document.removeEventListener("visibilitychange", heartbeat); const sessionKey = usageSessionKey.current; usageSessionKey.current = null; usageSessionDay.current = ""; if (sessionKey) supabase.rpc("medify_end_usage_session", { p_session_key: sessionKey }); }; }, [profile?.id, ensureUsageSession, sendUsageHeartbeat]);
  useEffect(() => { if (profile?.initials !== "JA" || profile.role !== "creator") return; const load = async () => { const [presenceResult, sessionsResult] = await Promise.all([supabase.from("medify_user_presence").select("last_seen,last_activity,medify_profiles!inner(initials)"), supabase.from("medify_usage_sessions").select("id,first_opened,started_at,last_activity,last_seen,active_seconds,last_tool_used,tool_counts,medify_profiles!inner(initials)")]); if (!presenceResult.error) setPresence((presenceResult.data || []).map((item) => ({ last_seen: item.last_seen, last_activity: item.last_activity, initials: item.medify_profiles.initials }))); if (!sessionsResult.error) setUsageSessions(sessionsResult.data || []); setUsageHealth((state) => ({ ...state, presenceError: presenceResult.error?.message || "", sessionsError: sessionsResult.error?.message || "", lastRead: new Date().toISOString() })); }; load(); const timer = setInterval(load, HEARTBEAT_MS); return () => clearInterval(timer); }, [profile?.id, profile?.initials, profile?.role, view, usageRefresh]);
  useEffect(() => { if (!running) return undefined; const interval = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(interval); }, [running]); useEffect(() => { if (!toast) return undefined; const timeout = setTimeout(() => setToast(""), 2600); return () => clearTimeout(timeout); }, [toast]);
  useEffect(() => { localStorage.setItem("medify-active-call-draft", JSON.stringify({ fields: call, followup, startedAt })); }, [call, followup, startedAt]); useEffect(() => localStorage.setItem("medify-call-reports", JSON.stringify(reports)), [reports]); useEffect(() => localStorage.setItem("medify-workdesk-filter-draft", JSON.stringify(filter)), [filter]); useEffect(() => localStorage.setItem("medify-workdesk-order-draft", JSON.stringify(order)), [order]); useEffect(() => localStorage.setItem("medify-workdesk-claim-draft", JSON.stringify(claims)), [claims]); useEffect(() => localStorage.setItem("medify-workdesk-general-draft", JSON.stringify(general)), [general]);
  const notify = (message) => setToast(message);
  const copy = async (title, text, saveRecent = true) => { recordUsage(USAGE_TOOLS.includes(title) ? title : undefined); try { await navigator.clipboard.writeText(text); if (saveRecent) { const item = { id: crypto.randomUUID(), title, text, at: Date.now() }; setRecent((items) => { const next = [item, ...items].slice(0, 20); localStorage.setItem("medify-workdesk-recent", JSON.stringify(next)); return next; }); } notify("Copied to clipboard."); setCopyFx(current => current + 1); } catch { notify("Copy was blocked. Select the preview text manually."); } };
  const newCall = () => { if (running && !window.confirm("Start a new call? The current unsaved timer will be cleared.")) return; setCall(BLANK_CALL); setFollowup({ needed: false, date: "", note: "" }); setStartedAt(null); localStorage.removeItem("medify-active-call-draft"); };
  const startTimer = () => { recordUsage("Call Notes", true); const value = Date.now(); setNow(value); setStartedAt(value); notify("Call timer started."); };
  const stopTimer = async () => { if (!running) return; recordUsage("Call Notes", true); const stop = Date.now(); const fields = { ...call, "Agent Initials": agent, "Follow-up Needed": followup.needed ? "Yes" : "No", "Follow-up Date": followup.date, "Follow-up Note": followup.note }; const report = { id: `local-${startedAt}-${stop}`, start: startedAt, stop, seconds: Math.floor((stop - startedAt) / 1000), fields, callDriver: detectCallDriver(call), followUpNeeded: followup.needed, followUpDate: followup.date, followUpNote: followup.note }; setStartedAt(null); setReports((items) => [report, ...items]); const base = { agent_id: profile.id, started_at: new Date(report.start).toISOString(), stopped_at: new Date(report.stop).toISOString(), duration_seconds: report.seconds, call_driver: report.callDriver, note_fields: fields }; let { data, error } = await supabase.from("medify_call_reports").insert({ ...base, follow_up_needed: followup.needed, follow_up_date: followup.date || null, follow_up_note: followup.note || null }).select().single(); if (error && /follow_up/i.test(error.message)) ({ data, error } = await supabase.from("medify_call_reports").insert(base).select().single()); if (error) notify(`Saved locally; online save failed: ${error.message}`); else { setReports((items) => items.map((item) => item.id === report.id ? { ...report, id: data.id, remote: true } : item)); notify("Call stopped and saved to Reports."); } };
  const updateReport = async (report, update) => { const next = { ...report, ...update, stop: report.start + update.seconds * 1000 }; setReports((items) => items.map((item) => item.id === report.id ? next : item)); if (report.remote) { const payload = { duration_seconds: update.seconds, stopped_at: new Date(next.stop).toISOString(), follow_up_needed: update.followUpNeeded, follow_up_date: update.followUpDate || null, follow_up_note: update.followUpNote || null }; let { error } = await supabase.from("medify_call_reports").update(payload).eq("id", report.id); if (error && /follow_up/i.test(error.message)) ({ error } = await supabase.from("medify_call_reports").update({ duration_seconds: update.seconds, stopped_at: new Date(next.stop).toISOString() }).eq("id", report.id)); if (error) notify(`Saved locally; online update failed: ${error.message}`); else notify("Report updated."); } };
  const deleteReport = async (report) => { if (!window.confirm("Delete this saved call report? This cannot be undone.")) return; setReports((items) => items.filter((item) => item.id !== report.id)); if (report.remote) { const { error } = await supabase.from("medify_call_reports").delete().eq("id", report.id); if (error) return notify(`Delete failed: ${error.message}`); } notify("Report deleted."); };
  const submitAuth = async (event) => { event.preventDefault(); setAuthError(""); try { const username = auth.username.trim().toLowerCase(); const email = usernameEmail(username); if (mode === "login") { const { error } = await supabase.auth.signInWithPassword({ email, password: auth.password }); if (error) throw error; } else { const { data, error } = await supabase.auth.signUp({ email, password: auth.password }); if (error) throw error; if (!data.session) { const { error: signInError } = await supabase.auth.signInWithPassword({ email, password: auth.password }); if (signInError) throw Error("This username already exists. Use the original PIN, or ask the creator to remove the incomplete test account."); } const { error: redeemError } = await supabase.rpc("medify_redeem_invite", { p_code: auth.code.trim(), p_username: username, p_initials: auth.initials }); if (redeemError) throw redeemError; } } catch (error) { setAuthError(error.message); } };
  const searchTools = (value) => { const query = value.toLowerCase(); if (!query) return; setView("workdesk"); const key = query.includes("claim") ? "claim" : query.includes("filter") ? "filter" : query.includes("replacement") || query.includes("order") || query.includes("email") || query.includes("case") || query.includes("refund") || query.includes("fraud") ? "general" : "call"; setFolds({ ...folds, [key]: true }); };
  if (loading) return <main className="loading-page" role="status"><Icon name="note" size={30}/><strong>Loading your workspace…</strong></main>;
  if (!session || !profile) return <AuthScreen auth={auth} setAuth={setAuth} mode={mode} setMode={setMode} error={authError} onSubmit={submitAuth} initials={activeInitials}/>;
  const nav = (id, label, icon) => <button aria-current={view === id ? "page" : undefined} className={view === id ? "active" : ""} onClick={() => setView(id)}><Icon name={icon}/>{label}</button>;
  return <main className="app-shell"><a className="skip-link" href="#workspace-content">Skip to workspace</a>
    <header className="site-header"><button className="brand-lockup" onClick={() => setView("workdesk")}><img src={`${import.meta.env.BASE_URL}personal-notes-avatar.png`} alt=""/><span><strong>Personal Notes</strong><small>Support workspace</small></span></button>
      <div className="global-search"><Icon name="search"/><input aria-label="Find a workspace tool" onChange={(event) => searchTools(event.target.value)} placeholder="Find a tool: call, filter, order, claim…" onKeyDown={(event) => {
        if (event.key !== "Enter" || !event.currentTarget.value) return;
        const query = event.currentTarget.value.toLowerCase();
        const key = query.includes("claim") ? "claim" : query.includes("filter") ? "filter" : query.includes("replacement") || query.includes("order") ? "order" : query.includes("email") || query.includes("case") ? "general" : "call";
        const target = document.getElementById(`tool-${key}`); target?.scrollIntoView({ block: "start" }); (target?.querySelector('input[aria-label="Claim Number"]') || target?.querySelector("input, textarea, select"))?.focus({ preventScroll: true });
      }}/><kbd aria-hidden="true">Enter</kbd></div>
      <div className="header-links"><button className="motion-toggle" type="button" aria-pressed={motionMode === "full"} aria-label={`Animation mode: ${motionMode === "full" ? "Full Motion" : "Calm"}. Switch animation mode`} title="Toggle Full Motion / Calm" onClick={() => setMotionMode(mode => mode === "full" ? "calm" : "full")}><span className="motion-toggle-symbol" aria-hidden="true">✦</span><span className="motion-toggle-label">{motionMode === "full" ? "Full Motion" : "Calm"}</span></button><div className="recent-wrap"><button id="recent-trigger" aria-expanded={recentOpen} aria-controls="recent-notes" aria-haspopup="dialog" onClick={() => setRecentOpen(!recentOpen)}><Icon name="clock"/><span>Recent</span></button>{recentOpen && <RecentMenu items={recent} onCopy={copy} onClose={() => setRecentOpen(false)}/>}</div><button aria-haspopup="dialog" onClick={() => { setRecentOpen(false); setSettingsOpen(true); }}><Icon name="settings"/><span>Settings</span></button><span className="user-avatar" title={`Signed in as ${agent}`} aria-label={`Signed in as ${agent}`}>{agent}</span></div>
    </header>
    <nav className="main-nav" aria-label="Main navigation">{nav("workdesk", "WorkDesk", "grid")}{nav("reports", "Reports", "chart")}{nav("drivers", "Call Drivers", "phone")}{profile.initials === "JA" && profile.role === "creator" && nav("admin-usage", "Admin Usage", "chart")}<span><Icon name="calendar"/>{new Date().toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}<b>·</b>Support Team</span></nav>
    <div id="workspace-content" tabIndex="-1">{view === "workdesk" && <WorkDesk state={{ call, setCall, followup, setFollowup, filter, setFilter, order, setOrder, claims, setClaims, general, setGeneral, agent, running, seconds, startTimer, stopTimer, newCall, copy, folds, setFolds, trackTool: recordUsage }}/>} {view === "reports" && <Reports reports={reports} copy={copy} updateReport={updateReport} deleteReport={deleteReport}/>} {view === "drivers" && <Drivers reports={reports}/>} {view === "admin-usage" && profile.initials === "JA" && profile.role === "creator" && <WebsiteUsage presence={presence} initials={initials} usageSessions={usageSessions} usageHealth={usageHealth} currentInitial={profile.initials} onRefresh={() => setUsageRefresh((value) => value + 1)}/>}</div>
    {copyFx > 0 && <div key={copyFx} className="copy-celebration" aria-hidden="true"><span className="copy-celebration-mark">✓</span>{Array.from({ length: 9 }, (_, i) => <i key={i} style={{ "--ray": i }}/>)}</div>}
    {settingsOpen && <Settings profile={profile} setProfile={setProfile} initials={initials} setInitials={setInitials} close={() => setSettingsOpen(false)} toast={notify}/>} {toast && <div className="toast" role="status"><Icon name={/failed|blocked|error/i.test(toast) ? "alert" : "check"}/><span>{toast}</span></div>}
  </main>;
}
