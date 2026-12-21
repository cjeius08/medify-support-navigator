import { describe, expect, it } from "vitest";
import { appendSnippet, toggleCaseSnippet, smartCaseWorkflow, missingCaseEmailFields, buildCallNote, buildFilterNote, buildFraudEmail, buildSmartCaseNote, buildWarrantyReply, buildReturnEmail, buildUpsEmail, canCopyWarrantyReply, canCopyReturnEmail, canCopyUpsEmail, returnEmailKind, upsEmailKind, UPS_LOST_SUBCATEGORIES, caseQuickOptions, detectCallDriver, FILTER_SKUS, FILTER_VARIANT_IDS, followupState, MASTER_SKUS, parseFraudOrderNumbers, periodKey, replacementCode } from "./workdeskData";

describe("WorkDesk helpers", () => {

  it("toggles case quick actions without duplicate lines and preserves handwritten context", () => {
    expect(toggleCaseSnippet("", "Photos Sent")).toBe("Photos Sent");
    expect(toggleCaseSnippet("Photos Sent", "Photos Sent")).toBe("");
    expect(toggleCaseSnippet("Examined the carton", "Photos Sent")).toBe("Examined the carton\nPhotos Sent");
    expect(toggleCaseSnippet("Examined the carton\nPhotos Sent", "Photos Sent")).toBe("Examined the carton");
    expect(toggleCaseSnippet("Photos Sent\nPhotos sent\nInvestigated", "Photos Sent")).toBe("Investigated");
    expect(toggleCaseSnippet("Photos were requested", "Photos requested")).toBe("Photos were requested\nPhotos requested");
    expect(appendSnippet("Photos Sent", "Photos Sent")).toBe("Photos Sent\nPhotos Sent");
  });

  it("explains automatic Smart Case stages without falsely completing steps", () => {
    expect(smartCaseWorkflow({ caseType: "UPS Damaged Claim" }).stage).toBe("UPS damaged claim");
    expect(smartCaseWorkflow({ caseType: "UPS Damaged Claim", "Action Taken": "Photos requested" }).stage).toBe("Photos requested");
    expect(smartCaseWorkflow({ caseType: "UPS Damaged Claim", "Action Taken": "Photos requested\nPhotos Sent" }).stage).toBe("Photos received");
    expect(smartCaseWorkflow({ caseType: "UPS Lost Claim" }).stage).toBe("UPS lost claim");
    expect(smartCaseWorkflow({ caseType: "UPS Lost Claim", "Claim Status": "Claim Issued" }).stage).toBe("Claim Issued selected");
    expect(smartCaseWorkflow({ caseType: "Return / Refund", Issue: "Not satisfied with the order" }).next).toContain("Sent RL for return");
    expect(smartCaseWorkflow({ caseType: "Return / Refund", Issue: "Wrong Filter Received\nSent RL for return" }).stage).toContain("return label sent");
    expect(smartCaseWorkflow({ caseType: "Return / Refund", Resolution: "Returned to the warehouse\nProcessed refund", returnEmailTemplate: "refundProcessed" }).stage).toContain("refund processed");
    expect(smartCaseWorkflow({ caseType: "Warranty Replacement", Resolution: "Processed replacement" }).stage).toBe("Warranty replacement processed");
    expect(smartCaseWorkflow({ caseType: "General Inquiry" })).toBeNull();
  });

  it("identifies required copy fields for UPS, return, warranty, and fraud emails", () => {
    const upsRequest = { caseType: "UPS Damaged Claim", "Action Taken": "Photos requested" };
    expect(missingCaseEmailFields("ups", upsRequest)).toEqual(["Customer Name"]);
    expect(missingCaseEmailFields("ups", { ...upsRequest, "Customer Name": "Kim" })).toEqual([]);
    const upsReplacement = { caseType: "UPS Damaged Claim", "Action Taken": "Photos Sent", "Customer Name": "Kim" };
    expect(missingCaseEmailFields("ups", upsReplacement)).toEqual([
      "Customer Resolution: Replacement", "Processed replacement", "New Replacement Order Number"
    ]);
    expect(missingCaseEmailFields("ups", {
      ...upsReplacement, customerResolution: "Replacement", Resolution: "Processed replacement", "Replacement Order ID": "811370"
    })).toEqual([]);
    expect(missingCaseEmailFields("ups", { caseType: "UPS Lost Claim" })).toEqual([]);

    const returnLabel = { caseType: "Return / Refund", Issue: "Wrong Filter Received\nSent RL for return" };
    expect(missingCaseEmailFields("return", returnLabel)).toEqual([
      "Customer Name", "Return Outcome: Refund or Replacement", "Return Tracking Number"
    ]);
    expect(missingCaseEmailFields("return", {
      ...returnLabel, "Customer Name": "Kim", returnOutcome: "Refund", "Tracking Number": "1Z-TEST"
    })).toEqual([]);
    expect(missingCaseEmailFields("return", { caseType: "Return / Refund", Issue: "Not satisfied with the order" })).toEqual([]);

    expect(missingCaseEmailFields("warranty", {
      caseType: "Warranty Replacement", Resolution: "Processed replacement", "Action Taken": "Address updated"
    })).toEqual(["Customer Name", "Replacement Order Number", "Updated Shipping Address"]);
    expect(missingCaseEmailFields("warranty", {
      caseType: "Warranty Replacement", "Customer Name": "Kim", Resolution: "Processed replacement",
      "Replacement Order ID": "811370", "Action Taken": "Address updated", "Updated Shipping Address": "123 Main St"
    })).toEqual([]);
    expect(missingCaseEmailFields("fraud", { "Order ID": "" }, "")).toEqual(["Customer Name", "Order Number(s)"]);
    expect(missingCaseEmailFields("fraud", { "Order ID": "811370" }, "Kim")).toEqual([]);
  });



  it("keeps UPS Lost subcategories optional and preserves the existing claim and refund quick options", () => {
    expect(UPS_LOST_SUBCATEGORIES).toEqual([
      "Lost in Transit", "Delivered but Not Received", "Delivered to Wrong Address", "Returned to Sender"
    ]);
    const base = { caseType: "UPS Lost Claim", Issue: "Lost", "Claim Status": "Package Search In Progress", customerResolution: "Refund", Resolution: "Processed refund" };
    expect(buildSmartCaseNote(base, "JA")).not.toContain("UPS Lost Subcategory:");
    for (const subcategory of UPS_LOST_SUBCATEGORIES) {
      expect(buildSmartCaseNote({ ...base, upsLostSubcategory: subcategory }, "JA")).toContain(`UPS Lost Subcategory: ${subcategory}`);
    }
    expect(buildSmartCaseNote({ ...base, upsLostSubcategory: "not-a-valid-category" }, "JA")).not.toContain("UPS Lost Subcategory");
    expect(buildSmartCaseNote({ ...base, caseType: "UPS Damaged Claim", upsLostSubcategory: "Lost in Transit" }, "JA")).not.toContain("UPS Lost Subcategory:");
    expect(caseQuickOptions("UPS Lost Claim", "Refund").resolutions).toContain("Processed refund");
    expect(caseQuickOptions("UPS Damaged Claim", "Replacement").resolutions).toContain("Processed replacement");
    expect(caseQuickOptions("UPS Lost Claim", "").actions).toContain("Priority fulfillment requested");
  });

  it("creates a warm UPS Lost replacement email for Claim Issued without inventing unfinished actions", () => {
    const base = { caseType: "UPS Lost Claim", "Claim Status": "Claim Issued", "Customer Name": "Kim", customerResolution: "Replacement", "Replacement Order ID": "811370", Resolution: "Processed replacement" };
    expect(upsEmailKind(base)).toBe("lostClaimIssued");
    expect(canCopyUpsEmail(base)).toBe(true);
    const email = buildUpsEmail(base);
    expect(email).toContain("Hi Kim,");
    expect(email).toContain("UPS claim we filed has been approved");
    expect(email).toContain("processed your replacement. Your new order number is #811370.");
    expect(email).toContain("1–3 business days");
    expect(email).toContain("3–7 business days");
    expect(email).toContain("tracking information is available");
    expect(email).not.toContain("today's fulfillment batch");
    expect(buildUpsEmail({ ...base, "Action Taken": "Priority fulfillment requested" })).toContain("today's fulfillment batch");
    expect(canCopyUpsEmail({ ...base, "Replacement Order ID": "" })).toBe(false);
    expect(canCopyUpsEmail({ ...base, "Customer Name": "" })).toBe(false);
    expect(buildUpsEmail({ ...base, "Customer Name": "" })).toContain("Hi [Customer Name],");
    const pending = { ...base, Resolution: "" };
    expect(canCopyUpsEmail(pending)).toBe(false);
    expect(buildUpsEmail(pending)).not.toContain("gone ahead and processed your replacement");
    expect(buildUpsEmail(pending)).not.toContain("1–3 business days");
    const refund = { ...base, customerResolution: "Refund", Resolution: "Processed refund" };
    expect(canCopyUpsEmail(refund)).toBe(false);
    expect(buildUpsEmail(refund)).not.toContain("processed your replacement");
    expect(upsEmailKind({ ...base, "Claim Status": "Package Search In Progress" })).toBe("");
    expect(upsEmailKind({ ...base, caseType: "General Inquiry" })).toBe("");
  });

  it("requests full UPS Damaged photo evidence before generating a photo-received replacement email", () => {
    const base = { caseType: "UPS Damaged Claim", "Customer Name": "Alex", "Action Taken": "Photos requested" };
    expect(upsEmailKind(base)).toBe("damagedPhotosRequested");
    expect(canCopyUpsEmail(base)).toBe(true);
    const request = buildUpsEmail(base);
    for (const item of [
      "Hi Alex,", "packaging material", "shipping label", "tracking number", "manufacturer's certificate",
      "round stamp", "all six sides of the package", "top and two sides", "bottom and opposite sides", "UPS"
    ]) expect(request).toContain(item);
    expect(request).not.toContain("processed your replacement");
    expect(canCopyUpsEmail({ ...base, "Customer Name": "" })).toBe(false);
    const received = { ...base, "Action Taken": "Photos requested\nPhotos Sent", customerResolution: "Replacement", Resolution: "Processed replacement", "Replacement Order ID": "811371" };
    expect(upsEmailKind(received)).toBe("damagedPhotosSent");
    expect(canCopyUpsEmail(received)).toBe(true);
    const processed = buildUpsEmail(received);
    expect(processed).toContain("Thank you so much for sending the photos we requested.");
    expect(processed).toContain("take care of the UPS claim on your behalf");
    expect(processed).toContain("processed your replacement. Your new order number is #811371.");
    expect(processed).toContain("1–3 business days");
    expect(processed).not.toContain("today's fulfillment batch");
    expect(buildUpsEmail({ ...received, "Action Taken": "Photos Sent\nPriority fulfillment requested" })).toContain("today's fulfillment batch");
    const unresolved = { ...received, Resolution: "Replacement pending" };
    expect(canCopyUpsEmail(unresolved)).toBe(false);
    expect(buildUpsEmail(unresolved)).not.toContain("processed your replacement");
    expect(buildUpsEmail(unresolved)).not.toContain("1–3 business days");
    expect(canCopyUpsEmail({ ...received, customerResolution: "Refund" })).toBe(false);
    expect(canCopyUpsEmail({ ...received, "Replacement Order ID": "" })).toBe(false);
    expect(upsEmailKind({ ...base, "Action Taken": "" })).toBe("");
    expect(upsEmailKind({ ...base, caseType: "UPS Lost Claim" })).toBe("");
    expect(caseQuickOptions("UPS Damaged Claim", "Replacement").actions).toEqual(expect.arrayContaining(["Photos requested", "Photos Sent", "Priority fulfillment requested"]));
  });



  it("shows the incorrect-filter return email only when both the reason and return label are selected", () => {
    const fields = { caseType: "Return / Refund", Issue: "Wrong Filter Received\nSent RL for return" };
    expect(returnEmailKind(fields)).toBe("incorrectFilterLabel");
    const preview = buildReturnEmail(fields);
    expect(preview.startsWith("Hi [Customer Name],\n\n")).toBe(true);
    expect(preview).toContain("Please follow the instructions below to start the return process.");
    expect(preview).toContain("Please see the attached prepaid return label.");
    expect(preview).toContain("[Return Tracking Number]");
    expect(preview).toContain("[refund or replacement]");
    expect(canCopyReturnEmail(fields)).toBe(false);
    for (const issue of ["Wrong Filter Received", "Not satisfied with the order", "Return / Refund"]) {
      const other = { caseType: "Return / Refund", Issue: issue };
      expect(returnEmailKind(other)).toBe("");
      expect(buildReturnEmail(other)).toBe("");
    }
    expect(returnEmailKind({ ...fields, Issue: fields.Issue + "\nNot satisfied with the order" })).toBe("dissatisfiedReturnLabel");
    expect(buildReturnEmail({ ...fields, caseType: "General Inquiry" })).toBe("");
    expect(caseQuickOptions("Return / Refund").issues).toContain("Not satisfied with the order");
    expect(caseQuickOptions("Return / Refund").actions).toEqual(["Photos Sent", "Attached Invoice"]);
  });

  it("opens Smart Email for any return label selection, regardless of issue or incomplete saved refund template", () => {
    const base = { caseType: "Return / Refund", "Customer Name": "Test", "Tracking Number": "1ZTEST" };
    for (const issue of ["Sent RL for return", "Return / Refund\nSent RL for return", "Custom issue\nSent RL for return"]) {
      const fields = { ...base, Issue: issue };
      expect(returnEmailKind(fields)).toBe("generalReturnLabel");
      expect(buildReturnEmail(fields)).toContain("tracking number is 1ZTEST");
      expect(canCopyReturnEmail(fields)).toBe(true);
    }
    expect(returnEmailKind({ ...base, Issue: "Sent RL for return", returnEmailTemplate: "refundProcessed" })).toBe("generalReturnLabel");
    expect(returnEmailKind({ ...base, Issue: "Custom issue", Resolution: "Sent RL for return" })).toBe("generalReturnLabel");
    expect(returnEmailKind({ ...base, Issue: "Custom issue" })).toBe("");
  });

  it("generates dissatisfied return instructions after the return label is sent, without claiming a processed refund", () => {
    const fields = { caseType: "Return / Refund", Issue: "Sent RL for return\nNot satisfied with the order\nReturn / Refund", Resolution: "Return instructions provided", SKU: "MA-40-W2-V3.0, MA-40E-1" };
    expect(returnEmailKind(fields)).toBe("dissatisfiedReturnLabel");
    expect(buildReturnEmail(fields)).toContain("[Return Tracking Number]");
    expect(missingCaseEmailFields("return", fields)).toEqual(["Customer Name", "Return Tracking Number"]);
    expect(canCopyReturnEmail(fields)).toBe(false);
    const ready = { ...fields, "Customer Name": "Kim", "Tracking Number": "1Z-RETURN-TEST" };
    expect(canCopyReturnEmail(ready)).toBe(true);
    expect(missingCaseEmailFields("return", ready)).toEqual([]);
    const email = buildReturnEmail(ready);
    expect(email).toContain("Hi Kim,");
    expect(email).toContain("tracking number is 1Z-RETURN-TEST");
    expect(email).toContain("receives and reviews your return");
    expect(email).not.toContain("prepaid");
    expect(email).not.toContain("processed your refund");
    expect(returnEmailKind({ ...fields, Issue: "Not satisfied with the order" })).toBe("");
  });

  it("generates return label email for Ordered Incorrect Filter only after Sent RL for return", () => {
    expect(caseQuickOptions("Return / Refund").issues).toContain("Ordered Incorrect Filter");
    const base = { caseType: "Return / Refund", Issue: "Ordered Incorrect Filter" };
    expect(returnEmailKind(base)).toBe("");
    expect(buildReturnEmail(base)).toBe("");
    const sent = { ...base, Issue: "Ordered Incorrect Filter\nSent RL for return" };
    expect(returnEmailKind(sent)).toBe("incorrectFilterLabel");
    expect(buildReturnEmail(sent)).toContain("Please see the attached prepaid return label.");
    expect(buildReturnEmail(sent)).toContain("[Return Tracking Number]");
    expect(canCopyReturnEmail(sent)).toBe(false);
    const ready = {
      ...sent, "Customer Name": "Kim", "Tracking Number": "1Z-123", returnOutcome: "Refund"
    };
    expect(buildReturnEmail(ready)).toContain("Hi Kim,");
    expect(buildReturnEmail(ready)).toContain("tracking number is 1Z-123");
    expect(buildReturnEmail(ready)).toContain("process your refund promptly");
    expect(canCopyReturnEmail(ready)).toBe(true);
    expect(buildSmartCaseNote(ready, "JA")).toContain("Ordered Incorrect Filter\nSent RL for return");
    expect(buildSmartCaseNote(ready, "JA")).toContain("Return Outcome: Refund");
    const replacement = { ...ready, returnOutcome: "Replacement" };
    expect(buildReturnEmail(replacement)).toContain("process your replacement promptly");
    expect(returnEmailKind({ ...sent, Issue: "Ordered Incorrect Filter\nNot satisfied with the order\nSent RL for return" })).toBe("dissatisfiedReturnLabel");
    expect(returnEmailKind({ ...sent, Issue: "Ordered Incorrect Filter\nReturn / Refund" })).toBe("");
    expect(returnEmailKind({ ...sent, caseType: "General Inquiry" })).toBe("");
    // Existing wrong-filter trigger continues to work.
    expect(returnEmailKind({ ...sent, Issue: "Wrong Filter Received\nSent RL for return" })).toBe("incorrectFilterLabel");
  });

  it("adjusts the return label email and copied note to Refund or Replacement independently", () => {
    const base = {
      caseType: "Return / Refund",
      "Order ID": "98765",
      "Order Date": "2026-11-11",
      "Customer Name": "Kim",
      Issue: "Wrong Filter Received\nSent RL for return",
      "Tracking Number": "1Z123TEST",
      "Action Taken": ""
    };
    const refund = { ...base, returnOutcome: "Refund" };
    const replacement = { ...base, returnOutcome: "Replacement" };
    expect(canCopyReturnEmail(refund)).toBe(true);
    expect(canCopyReturnEmail(replacement)).toBe(true);
    expect(buildReturnEmail(refund).startsWith("Hi Kim,\n\n")).toBe(true);
    expect(canCopyReturnEmail({ ...refund, "Customer Name": "" })).toBe(false);
    expect(buildReturnEmail({ ...refund, "Customer Name": "" })).toContain("Hi [Customer Name],");
    expect(buildReturnEmail(refund)).toContain("tracking number is 1Z123TEST");
    expect(buildReturnEmail(refund)).toContain("we'll process your refund promptly");
    expect(buildReturnEmail(refund)).not.toContain("we'll process your replacement promptly");
    expect(buildReturnEmail(replacement)).toContain("we'll process your replacement promptly");
    expect(buildReturnEmail(replacement)).not.toContain("we'll process your refund promptly");
    expect(buildReturnEmail(refund)).not.toContain("photos we requested");
    const withPhotos = { ...refund, "Action Taken": "Photos Sent" };
    expect(buildReturnEmail(withPhotos)).toContain("Thank you for sending the photos we requested.");
    const note = buildSmartCaseNote(withPhotos, "JA");
    expect(note).toContain("Tracking Number: 1Z123TEST");
    expect(note).toContain("Return Outcome: Refund");
    expect(note).toContain("Action Taken: Photos Sent");
    expect(note).not.toContain("returnOutcome:");
    expect(canCopyReturnEmail({ ...refund, "Tracking Number": "" })).toBe(false);
    expect(canCopyReturnEmail({ ...refund, returnOutcome: "" })).toBe(false);
  });

  it("provides a separate warehouse-received refund confirmation with optional attached invoice", () => {
    const template = {
      caseType: "Return / Refund",
      "Customer Name": "Kim",
      Issue: "Order Returned",
      Resolution: "Returned to the warehouse\nProcessed refund",
      returnOutcome: "Refund",
      returnEmailTemplate: "refundProcessed"
    };
    expect(returnEmailKind(template)).toBe("refundProcessed");
    expect(canCopyReturnEmail(template)).toBe(true);
    expect(canCopyReturnEmail({ ...template, "Customer Name": "" })).toBe(false);
    const body = buildReturnEmail(template);
    expect(body.startsWith("Hi Kim,\n\n")).toBe(true);
    expect(body).toContain("warehouse received your return, so we went ahead and processed your refund");
    expect(body).toContain("5–10 business days");
    expect(body).toContain("original payment method");
    expect(body).toContain("Spam or Junk folder");
    expect(body).not.toContain("attached a copy of the invoice");
    expect(body).not.toContain("UPS Access Point");
    const included = buildReturnEmail({ ...template, "Action Taken": "Attached Invoice" });
    expect(included).toContain("I've also attached a copy of the invoice showing the refund we processed today.");
    expect(buildSmartCaseNote({ ...template, "Action Taken": "Attached Invoice" }, "JA")).toContain("Action Taken: Attached Invoice");
    expect(returnEmailKind({ ...template, Resolution: "Returned to the warehouse" })).toBe("");
    expect(canCopyReturnEmail({ ...template, Resolution: "Processed refund" })).toBe(false);
    expect(returnEmailKind({ ...template, caseType: "Fraud / High Risk" })).toBe("");
    expect(buildSmartCaseNote(template, "JA")).not.toContain("returnEmailTemplate");
  });



  it("keeps all Filter Model SKUs available in Smart Case Notes while adding requested purifier models only there", () => {
    expect(FILTER_SKUS).toHaveLength(39);
    expect(FILTER_SKUS).not.toContain("MA-125R-1");
    expect(MASTER_SKUS).not.toContain("MA-125R-1");
    expect(FILTER_VARIANT_IDS).not.toHaveProperty("MA-125R-1");
    expect(FILTER_SKUS).toEqual(expect.arrayContaining(["MA-125UR-1", "MA-125UR-2"]));
    expect(MASTER_SKUS).toEqual(expect.arrayContaining(["MA-125UR-1", "MA-125UR-2", "MA-125-B1", "MA-125-W1"]));
    expect(FILTER_SKUS.every(sku => MASTER_SKUS.includes(sku))).toBe(true);
    expect(new Set(MASTER_SKUS).size).toBe(MASTER_SKUS.length);
    for (const sku of ["MA-35-W2", "MA-35-S2", "MA-40-B2"]) {
      expect(MASTER_SKUS).toContain(sku);
      expect(FILTER_SKUS).not.toContain(sku);
    }
  });


  it("generates a concise Flagged for Fraud Review note with Under Review status", () => {
    const note = buildSmartCaseNote({
      caseType: "Flagged for Fraud Review",
      "Order ID": "811370",
      "Order Date": "2026-10-17",
      Issue: "Old issue from a different case",
      Resolution: "Old resolution from a different case"
    }, "JA");
    expect(note).toBe([
      "Case Type: Flagged for Fraud Review",
      "Order Number: 811370",
      "Order Date: 2026-10-17",
      "Status: Under Review",
      "JA"
    ].join("\n"));
    expect(note).not.toContain("Old issue");
    expect(note).not.toContain("Old resolution");
    const blank = buildSmartCaseNote({ caseType: "Flagged for Fraud Review" }, "JA");
    expect(blank).toContain("Order Number: Not provided\nOrder Date: Not provided\nStatus: Under Review");

    for (const status of ["Passed", "Failed"]) {
      const updated = buildSmartCaseNote({ caseType: "Flagged for Fraud Review", "Order ID": "811370", "Order Date": "2026-10-17", fraudReviewStatus: status }, "JA");
      expect(updated).toContain(`Status: ${status}\nJA`);
    }
    expect(buildSmartCaseNote({ caseType: "Flagged for Fraud Review", fraudReviewStatus: "Unknown" }, "JA")).toContain("Status: Under Review");
    expect(buildSmartCaseNote({ caseType: "General Inquiry", fraudReviewStatus: "Failed" }, "JA")).not.toContain("fraudReviewStatus");
    expect(caseQuickOptions("Fraud / High Risk").resolutions).toContain("Order Cancelled");
  });


  it("defaults Fraud / High Risk flagged-for-fraud notes to Under Review and allows status updates", () => {
    const base = {
      caseType: "Fraud / High Risk",
      "Order ID": "801234",
      Issue: "Flagged for Fraud",
      Resolution: ""
    };
    const note = buildSmartCaseNote(base, "JA");
    expect(note).toContain("Issue: Flagged for Fraud\nStatus: Under Review\nResolution: Not provided");
    expect(note).not.toContain("fraudReviewStatus:");
    for (const status of ["Under Review", "Passed", "Failed"]) {
      expect(buildSmartCaseNote({ ...base, fraudReviewStatus: status }, "JA"))
        .toContain("Issue: Flagged for Fraud\nStatus: " + status + "\nResolution:");
    }
    expect(buildSmartCaseNote({ ...base, fraudReviewStatus: "Pending" }, "JA"))
      .toContain("Status: Under Review");
    expect(buildSmartCaseNote({ ...base, Issue: "Repeated fraudulent order", fraudReviewStatus: "Failed" }, "JA"))
      .not.toContain("Status:");
    expect(buildSmartCaseNote({ ...base, Issue: "Flagged for Fraud\nRepeated fraudulent order" }, "JA"))
      .toContain("Status: Under Review");
    expect(buildSmartCaseNote({ ...base, caseType: "General Inquiry" }, "JA")).not.toContain("Status: Under Review");
    expect(caseQuickOptions("Fraud / High Risk").issues).toContain("Flagged for Fraud");
  });

  it("keeps the pending warranty reply simple and never claims an unprocessed replacement", () => {
    const reply = buildWarrantyReply({ "Customer Name": "Kim", "Product Model": "MA-35" });
    expect(reply).toContain("Hi Kim,");
    expect(reply).toContain("Thank you so much for your patience while we worked on the issue with your MA-35.");
    expect(reply).toContain("keep you updated on the next steps");
    for (const absent of [
      "troubleshooting steps", "sending us the video", "updated shipping address",
      "I was able to process", "replacement order number", "1–3 business days",
      "today's fulfillment batch", "no need to send", "warranty will be transferred"
    ]) expect(reply.toLowerCase()).not.toContain(absent.toLowerCase());
    expect(reply).toContain("Warm regards,");
    expect(reply).not.toContain("Medify Air Customer Service Team");
    expect(reply).not.toContain("info@medifyair.com");
    expect(caseQuickOptions("Warranty Replacement").actions).toEqual([
      "Video received", "Troubleshooting completed", "Address updated", "Priority fulfillment requested"
    ]);
    expect(canCopyWarrantyReply({})).toBe(false);
    expect(canCopyWarrantyReply({ "Customer Name": "Kim" })).toBe(true);
  });

  it("shows video, troubleshooting and changed address only when confirmed", () => {
    const base = { "Customer Name": "Kim", "Product Model": "MA-35" };
    const video = buildWarrantyReply({ ...base, "Action Taken": "Video received" });
    expect(video).toContain("Thank you for sending us the video.");
    expect(video).not.toContain("complete the troubleshooting");
    const trouble = buildWarrantyReply({ ...base, "Action Taken": "Troubleshooting completed" });
    expect(trouble).toContain("complete the troubleshooting steps");
    expect(trouble).not.toContain("sending us the video");
    const addressUnselected = buildWarrantyReply({ ...base, "Updated Shipping Address": "123 Sample St." });
    expect(addressUnselected).not.toContain("123 Sample St.");
    const pendingAddress = { ...base, "Action Taken": "Address updated" };
    expect(canCopyWarrantyReply(pendingAddress)).toBe(false);
    expect(buildWarrantyReply(pendingAddress)).toContain("[Updated Shipping Address]");
    expect(canCopyWarrantyReply({ ...pendingAddress, "Updated Shipping Address": "123 Sample St." })).toBe(true);
  });

  it("uses requested replacement, delivery, warranty, no-return wording without signature", () => {
    const fields = {
      "Customer Name": "Kim",
      "Product Model": "MA-35",
      "Replacement Order ID": "#811370",
      "Updated Shipping Address": "16350 S Harbor Blvd, Apt 1408\nSanta Ana, CA 92704",
      "Action Taken": "Video received\nTroubleshooting completed\nAddress updated",
      Resolution: "Processed replacement"
    };
    const reply = buildWarrantyReply(fields);
    expect(reply).toContain("Hi Kim,");
    expect(reply).toContain("Thank you so much for your patience");
    expect(reply).toContain("taking the time to complete the troubleshooting steps");
    expect(reply).toContain("Thank you for sending us the video");
    expect(reply).toContain("I was able to process your replacement order, and your new order number is #811370.");
    expect(reply).toContain("16350 S Harbor Blvd, Apt 1408\nSanta Ana, CA 92704");
    expect(reply).toContain("Once your order has been processed, it will be fulfilled and shipped in 1–3 business days and delivered within 3–7 business days after.");
    expect(reply).toContain("An email confirmation will be sent once the order ships and the tracking information is available.");
    expect(reply).toContain("The warranty will be transferred to the replacement unit we're sending you");
    expect(reply).toContain("There's no need to send the defective unit back. You may properly dispose of it as you see fit.");
    expect(reply).not.toContain("today's fulfillment batch");
    expect(reply).not.toContain("Medify Air Customer Service Team");
    expect(reply).not.toContain("info@medifyair.com");
    expect(reply.trimEnd().endsWith("Warm regards,")).toBe(true);
    expect(canCopyWarrantyReply(fields)).toBe(true);
    expect(canCopyWarrantyReply({ ...fields, "Replacement Order ID": "" })).toBe(false);
    expect(canCopyWarrantyReply({ ...fields, "Updated Shipping Address": "" })).toBe(false);

    const priorityReply = buildWarrantyReply({
      ...fields, "Action Taken": fields["Action Taken"] + "\nPriority fulfillment requested"
    });
    expect(priorityReply).toContain("I've also made a special request to include your order in today's fulfillment batch so we can try to get it out sooner than the standard timeframe, if possible.");
    const note = buildSmartCaseNote({ ...fields, caseType: "Warranty Replacement", Issue: "Power Issue" }, "JA");
    expect(note).toContain("Action Taken: Video received\nTroubleshooting completed\nAddress updated");
    expect(note).toContain("Replacement Order ID: #811370");
  });

  it("keeps UPS Lost/Damaged claim actions separate and gates refund versus replacement resolutions", () => {
    const lost = caseQuickOptions("UPS Lost Claim", "Replacement");
    expect(lost.issues).toContain("Lost");
    expect(lost.actions).toContain("Filed UPS Lost Claim");
    expect(lost.actions).not.toContain("Filed UPS Damaged Claim");
    expect(lost.resolutions).toContain("Processed replacement");
    expect(lost.resolutions).not.toContain("Processed refund");
    const damaged = caseQuickOptions("UPS Damaged Claim", "Refund");
    expect(damaged.actions).toContain("Filed UPS Damaged Claim");
    expect(damaged.resolutions).toContain("Processed refund");
    expect(damaged.resolutions).not.toContain("Processed replacement");
    expect(caseQuickOptions("UPS Damaged Claim", "").resolutions).toEqual([]);
    expect(caseQuickOptions("Fraud / High Risk").issues).toEqual(["Flagged for Fraud", "Repeated fraudulent order"]);
  });

  it("includes an optional positive whole-number quantity immediately after the SKU", () => {
    const fields = { caseType: "Return / Refund", SKU: "MA-50R-1", Issue: "Return requested" };
    expect(buildSmartCaseNote({ ...fields, Quantity: "3" }, "JA")).toContain("SKU: MA-50R-1\nQuantity: 3\nIssue: Return requested");
    for (const quantity of ["", "0", "-1", "1.5", "abc", undefined]) {
      expect(buildSmartCaseNote({ ...fields, Quantity: quantity }, "JA")).not.toContain("Quantity:");
    }
    expect(buildSmartCaseNote({ ...fields, caseType: "Flagged for Fraud Review", Quantity: "3" }, "JA")).not.toContain("Quantity:");
  });

  it("builds clear UPS claim notes with independent customer resolution, claim status and existing code", () => {
    const note = buildSmartCaseNote({
      caseType: "UPS Lost Claim", "Order ID": "QA-UPS", "Order Date": "", SKU: "MA-50-W1",
      Issue: "Lost", "Tracking Number": "1ZTEST", "Claim Number": "CLM-22",
      "Claim Status": "Package Search In Progress", "Action Taken": "Filed UPS Lost Claim",
      customerResolution: "Replacement", Resolution: "Processed replacement"
    }, "JA", ["UPS | Lost | XXXXXX", "Tracking Shows No Movement"]);
    expect(note).toBe([
      "Case Type: UPS Lost Claim", "Order ID: QA-UPS", "Order Date: Not provided",
      "SKU: MA-50-W1", "Issue: Lost", "Tracking Number: 1ZTEST", "Claim Number: CLM-22",
      "Claim Status: Package Search In Progress", "Action Taken: Filed UPS Lost Claim",
      "Customer Resolution: Replacement", "Category: UPS",
      "Reason Code: UPS | Lost | QA-UPS", "Description: Tracking Shows No Movement",
      "Resolution: Processed replacement", "JA"
    ].join("\n"));
    const refunded = buildSmartCaseNote({caseType:"UPS Damaged Claim", Issue:"Damaged", customerResolution:"Refund", Resolution:"Processed refund"}, "JA");
    expect(refunded).toContain("Customer Resolution: Refund\nResolution: Processed refund");
    expect(refunded).not.toContain("Reason Code:");
  });

  it("retains special return label tracking and standard case-note details", () => {
    const note = buildSmartCaseNote({
      caseType: "Return / Refund", "Order ID": "123",
      Issue: "Sent RL for return", "Tracking Number": "1Z-RETURN", Resolution: "Processed refund"
    }, "JA");
    expect(note).toContain("Case Type: Return / Refund");
    expect(note).toContain("Tracking Number: 1Z-RETURN");
    expect(note).toContain("Resolution: Processed refund\nJA");
  });

  it("generates rescheduled and skipped charge dates without unrelated SKU fields", () => {
    for (const action of ["Rescheduled Charge Date", "Skipped Charge Date"]) {
      const note = buildFilterNote({ action, fromDate: "2026-11-25", toDate: "2027-01-25", selected: { "MA-50R-1": 1 }, notes: "Customer confirmed" }, "JA");
      expect(note).toBe([
        "Filter Club Subscription",
        "Action: " + action,
        "From Charge Date: 2026-11-25",
        "To Charge Date: 2027-01-25",
        "Additional Notes: Customer confirmed",
        "JA"
      ].join("\n"));
      expect(note).not.toContain("Variant ID");
      expect(note).not.toContain("Filter(s):");
    }
  });

  it("builds cancelled and added Filter Club notes with correct SKU and quantities", () => {
    expect(buildFilterNote({ action: "Cancelled Filter Club Subscription" }, "JA")).toBe([
      "Filter Club Subscription", "Action: Cancelled Filter Club Subscription", "JA"
    ].join("\n"));
    const added = buildFilterNote({ action: "Added Filter Club Subscription", selected: { "MA-50R-2": 2, "MA-35R-W2": 1 } }, "JA");
    expect(added).toContain("Action: Added Filter Club Subscription\nAdded Filter SKU(s):\nMA-50R-2 x2\nMA-35R-W2 x1");
    expect(added).toContain("Variant ID#:\nMA-50R-2: 43720696987715\nMA-35R-W2: 43720705704003");
    expect(added).not.toContain("Original Variant ID#");
    expect(added).not.toContain("Reason:");
  });

  it("partially converts two of four MA-50 filters while preserving both variant IDs", () => {
    const note = buildFilterNote({
      reason: "Variant Error",
      selected: { "MA-50R-1": 4 },
      conversions: { "MA-50R-1": { sku: "MA-50R-2", sourceQuantity: 2, quantity: 2 } }
    }, "JA");
    expect(note).toBe([
      "Filter Club Subscription",
      "Filter(s):",
      "MA-50R-1 x2 (Unchanged)",
      "MA-50R-2 x2 (Converted)",
      "Reason: Variant Error",
      "Original Variant ID#:",
      "MA-50R-1: 43720696922179",
      "New Variant ID#:",
      "MA-50R-2: 43720696987715",
      "Additional Notes:",
      "Converted MA-50R-1 x2 to MA-50R-2 x2",
      "Remaining MA-50R-1 x2 unchanged",
      "JA"
    ].join("\n"));
  });

  it("handles full conversion without a false remaining count and keeps original variant ID", () => {
    const note = buildFilterNote({
      reason: "Filter Variant Request",
      selected: { "MA-50R-1": 4 },
      conversions: { "MA-50R-1": { sku: "MA-50R-2", sourceQuantity: 4, quantity: 1 } }
    }, "JA");
    expect(note).toContain("Filter(s):\nMA-50R-2 x1 (Converted)\nReason: Filter Variant Request");
    expect(note).toContain("Original Variant ID#:\nMA-50R-1: 43720696922179\nNew Variant ID#:\nMA-50R-2: 43720696987715");
    expect(note).toContain("Converted MA-50R-1 x4 to MA-50R-2 x1");
    expect(note).not.toContain("Remaining MA-50R-1");
  });

  it("keeps unrelated filter SKUs, clamps partial quantities and ignores incomplete conversions", () => {
    const partial = buildFilterNote({
      reason: "Variant Error",
      selected: { "MA-50R-1": 4, "MA-15R-1": 1 },
      conversions: { "MA-50R-1": { sku: "MA-50R-2", sourceQuantity: 99, quantity: 2 } }
    }, "JA");
    expect(partial).toContain("MA-50R-2 x2 (Converted)\nMA-15R-1 x1 (Unchanged)");
    expect(partial).toContain("Converted MA-50R-1 x4 to MA-50R-2 x2");
    expect(partial).not.toContain("Remaining MA-50R-1");
    expect(partial).toContain("MA-15R-1: 43720703475779");

    const incomplete = buildFilterNote({
      reason: "Variant Error",
      selected: { "MA-50R-1": 4 },
      conversions: { "MA-50R-1": { sku: "MA-50", sourceQuantity: 2, quantity: 2 } }
    }, "JA");
    expect(incomplete).toContain("MA-50R-1 x4\nReason: Variant Error\nNew Variant ID#: 43720696922179");
    expect(incomplete).not.toContain("Converted MA-50R-1");
  });

  it("shows MA-35R-W2 Variant ID in direct notes and converted filter notes", () => {
    expect(FILTER_SKUS).toContain("MA-35R-W2");
    expect(MASTER_SKUS).toContain("MA-35R-W2");
    expect(FILTER_VARIANT_IDS["MA-35R-W2"]).toBe("43720705704003");
    expect(buildFilterNote({
      reason: "Variant Error", selected: { "MA-35R-W2": 1 }
    }, "JA")).toBe([
      "Filter Club Subscription",
      "Filter(s):",
      "MA-35R-W2 x1",
      "Reason: Variant Error",
      "New Variant ID#: 43720705704003",
      "JA"
    ].join("\n"));
    expect(buildFilterNote({
      reason: "Variant Error",
      selected: { "MA-35R-W1": 2 },
      conversions: { "MA-35R-W1": { sku: "MA-35R-W2", sourceQuantity: 1, quantity: 1 } }
    }, "JA")).toContain("New Variant ID#:\nMA-35R-W2: 43720705704003");
    expect(FILTER_VARIANT_IDS["MA-35R-W1"]).toBe("43720705671235");
  });

  it("shows MA-45R-2 Variant ID in filter notes and partial conversions", () => {
    expect(FILTER_SKUS).toContain("MA-45R-2");
    expect(MASTER_SKUS).toContain("MA-45R-2");
    expect(FILTER_VARIANT_IDS["MA-45R-2"]).toBe("67857759371331");
    expect(FILTER_VARIANT_IDS["MA-45R-1"]).toBe("67857759338563");
    expect(buildFilterNote({ reason: "Variant Error", selected: { "MA-45R-1": 1 } }, "JA"))
      .toContain("MA-45R-1 x1\nReason: Variant Error\nNew Variant ID#: 67857759338563");
    expect(buildFilterNote({ action: "Added Filter Club Subscription", selected: { "MA-45R-1": 1, "MA-45R-2": 2 } }, "JA"))
      .toContain("Variant ID#:\nMA-45R-1: 67857759338563\nMA-45R-2: 67857759371331");
    expect(buildFilterNote({ reason: "Variant Error", selected: { "MA-45R-2": 1 } }, "JA"))
      .toContain("MA-45R-2 x1\nReason: Variant Error\nNew Variant ID#: 67857759371331");
    expect(buildFilterNote({
      reason: "Variant Error",
      selected: { "MA-45R-1": 3 },
      conversions: { "MA-45R-1": { sku: "MA-45R-2", sourceQuantity: 2, quantity: 2 } }
    }, "JA")).toContain("Original Variant ID#:\nMA-45R-1: 67857759338563\nNew Variant ID#:\nMA-45R-2: 67857759371331");
  });

  it("recognizes MA-CARR-2 SKU and shows the correct variant ID for direct and converted notes", () => {
    expect(FILTER_SKUS).toContain("MA-CARR-2");
    expect(MASTER_SKUS).toContain("MA-CARR-2");
    expect(FILTER_VARIANT_IDS["MA-CARR-2"]).toBe("43720706064451");
    expect(buildFilterNote({ reason: "Variant Error", selected: { "MA-CARR-2": 1 } }, "JA"))
      .toContain("MA-CARR-2 x1\nReason: Variant Error\nNew Variant ID#: 43720706064451");
    expect(buildFilterNote({
      reason: "Variant Error",
      selected: { "MA-50R-1": 2 },
      conversions: { "MA-50R-1": { sku: "MA-CARR-2", sourceQuantity: 1, quantity: 1 } }
    }, "JA")).toContain("Original Variant ID#:\nMA-50R-1: 43720696922179\nNew Variant ID#:\nMA-CARR-2: 43720706064451");
  });

  it("uses MA-SMARTR-1 Variant ID in selected and converted filter notes", () => {
    expect(FILTER_SKUS).toContain("MA-SMARTR-1");
    expect(MASTER_SKUS).toContain("MA-SMARTR-1");
    expect(FILTER_VARIANT_IDS["MA-SMARTR-1"]).toBe("32288811188291");
    expect(buildFilterNote({ reason: "Variant Error", selected: { "MA-SMARTR-1": 1 } }, "JA"))
      .toContain("MA-SMARTR-1 x1\nReason: Variant Error\nNew Variant ID#: 32288811188291");
    expect(buildFilterNote({ reason: "Variant Error", selected: { "MA-15R-1": 1 }, conversions: { "MA-15R-1": { sku: "MA-SMARTR-1", quantity: 1 } } }, "JA"))
      .toContain("MA-SMARTR-1 x1 (Converted)\nReason: Variant Error\nOriginal Variant ID#:\nMA-15R-1: 43720703475779\nNew Variant ID#:\nMA-SMARTR-1: 32288811188291");
  });

  it("maps MA-40E-4 across all SKU pickers and the filter note", () => {
    expect(FILTER_SKUS).toContain("MA-40E-4");
    expect(MASTER_SKUS).toContain("MA-40E-4");
    expect(FILTER_VARIANT_IDS["MA-40E-4"]).toBe("31987508740163");
    expect(buildFilterNote({ reason: "Variant Error", selected: { "MA-40E-4": 1 } }, "JA")).toContain("MA-40E-4 x1\nReason: Variant Error\nNew Variant ID#: 31987508740163");
    expect(buildFilterNote({ reason: "Variant Error", selected: { "MA-40E-1": 1 }, conversions: { "MA-40E-1": { sku: "MA-40E-4", quantity: 1 } } }, "JA")).toContain("MA-40E-4 x1 (Converted)\nReason: Variant Error\nOriginal Variant ID#:\nMA-40E-1: 31576825987139\nNew Variant ID#:\nMA-40E-4: 31987508740163");
  });


  it("generates a first fraud notice with the recipient and single order number", () => {
    const email = buildFraudEmail("initial", "Ronald", "730889");
    expect(email).toContain("Hi Ronald,");
    expect(email).toContain("your recent order #730889 has been flagged");
    expect(email).toContain("cancel it as a precautionary measure");
    expect(email).toContain("info@medifyair.com | 888-258-1008");
    expect(email).not.toContain("#730923");
  });

  it("generates repeat-order follow-up emails and pluralizes multiple order numbers", () => {
    expect(parseFraudOrderNumbers("#730889, 730923; 730923\n730924")).toEqual(["730889", "730923", "730924"]);
    const email = buildFraudEmail("repeat", "Ronald", "#730889, 730923, 730924");
    expect(email).toContain("Your recent orders #730889, #730923, and #730924 were unfortunately identified again");
    expect(email).toContain("these orders were cancelled");
    expect(email).toContain("Amazon or Walmart");
    expect(buildFraudEmail("repeat", "", "")).toContain("Hi [Customer Name],");
    expect(buildFraudEmail("repeat", "", "")).toContain("[Order Number(s)]");
  });

  it("creates a copyable replacement code with order number", () => {
    expect(replacementCode("Warranty Replacement", "WR-01", "12345")).toBe("Warranty Replacement | WR-01 | 12345");
    expect(replacementCode("UPS", "UPS | Lost | XXXXXX", "12345")).toBe("UPS | Lost | 12345");
  });

  it("keeps quick inserts and does not overwrite the action", () => {
    expect(appendSnippet("Customer updated.", "Photos requested")).toBe("Customer updated.\nPhotos requested");
  });

  it("detects a driver from the manual call text", () => {
    expect(detectCallDriver({ "Reason for Calling": "Customer wants warranty replacement", "ACTION TAKEN": "Replacement processed" })).toBe("Warranty / Replacement");
  });

  it("identifies follow-ups due today", () => {
    expect(followupState({ followUpNeeded: true, followUpDate: "2026-09-10" }, new Date("2026-09-10T09:00:00"))).toBe("today");
  });

  it("groups call reports by the browser's local calendar date and Monday-based week", () => {
    const originalTz = process.env.TZ;
    process.env.TZ = "Asia/Manila";
    try {
      const afterMidnight = { start: new Date("2026-09-18T16:30:00.000Z").getTime() };
      const previousEvening = { start: new Date("2026-09-18T15:30:00.000Z").getTime() };
      expect(periodKey(afterMidnight, "Daily")).toBe("2026-09-19");
      expect(periodKey(previousEvening, "Daily")).toBe("2026-09-18");
      expect(periodKey(afterMidnight, "Weekly")).toBe("2026-09-14");
      expect(periodKey(previousEvening, "Weekly")).toBe("2026-09-14");
    } finally {
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
    }
  });

  it("keeps a cross-midnight call in the day and week where the call started", () => {
    const originalTz = process.env.TZ;
    process.env.TZ = "Asia/Manila";
    try {
      const report = {
        start: new Date("2026-09-18T15:58:00.000Z").getTime(),
        stop: new Date("2026-09-18T16:04:00.000Z").getTime()
      };
      expect(periodKey(report, "Daily")).toBe("2026-09-18");
      expect(periodKey(report, "Weekly")).toBe("2026-09-14");
    } finally {
      if (originalTz === undefined) delete process.env.TZ;
      else process.env.TZ = originalTz;
    }
  });

  it("always copies call fields in the fixed support-note order", () => {
    const text = buildCallNote({ "ACTION TAKEN": "Updated subscription", "Spoke With": "Shirley", "Agent Initials": "JA" }, "JA");
    expect(text).toBe([
      "Spoke With: Shirley", "Name on the Account: Not provided", "Order Num: Not provided", "Email Address: Not provided",
      "Contact #: Not provided", "Reason for Calling: Not provided", "ACTION TAKEN: Updated subscription",
      "Offered FC/Cross Sell: Not provided", "AC Call ID: Not provided", "JA"
    ].join("\n"));
  });
});
