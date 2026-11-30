import { Document, Font, Image, Page, renderToBuffer, StyleSheet, Text, View } from "@react-pdf/renderer";
import { printable } from "@/lib/apply/printable";
import { longDate, periodLabel, rupees } from "@/lib/household/payslip";
import type { PayrollReport, PayrollReportRow } from "@/lib/household/payrollReport";

// Automatic hyphenation splits names and labels oddly, so it's off.
Font.registerHyphenationCallback((word) => [word]);

const ink = "#14141f";
const dim = "#55586a";
const rule = "#c8c9d4";
const shade = "#f1f1f5";

const COLUMNS = { no: 22, name: 120, earnings: 150, deductions: 150, net: 78, pending: 78 } as const;

const styles = StyleSheet.create({
  page: { paddingTop: 32, paddingBottom: 44, paddingHorizontal: 32, fontFamily: "Helvetica", fontSize: 9, lineHeight: 1.35, color: ink },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-end", borderBottomWidth: 2, borderBottomColor: ink, paddingBottom: 8 },
  household: { fontFamily: "Helvetica-Bold", fontSize: 15, lineHeight: 1.2 },
  subtitle: { fontSize: 8, color: dim, marginTop: 4 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 13, lineHeight: 1.2, textAlign: "right" },
  small: { fontSize: 8, color: dim },
  people: { flexDirection: "row", gap: 12, marginTop: 10 },
  preview: { marginTop: 10, padding: 8, borderWidth: 1.5, borderColor: ink, borderStyle: "dashed", borderRadius: 4 },
  person: { flex: 1, borderWidth: 1, borderColor: rule, borderRadius: 4, padding: 8 },
  label: { fontSize: 7, color: dim, textTransform: "uppercase", letterSpacing: 0.5 },
  personName: { fontFamily: "Helvetica-Bold", fontSize: 11, marginTop: 2 },
  summary: { flexDirection: "row", gap: 8, marginTop: 10 },
  stat: { flex: 1, backgroundColor: shade, borderRadius: 4, padding: 8 },
  statValue: { fontFamily: "Helvetica-Bold", fontSize: 12, marginTop: 2 },
  table: { marginTop: 12, borderWidth: 1, borderColor: rule, borderRadius: 4 },
  headRow: { flexDirection: "row", backgroundColor: shade, borderBottomWidth: 1, borderBottomColor: rule, fontFamily: "Helvetica-Bold", fontSize: 8 },
  row: { flexDirection: "row", borderBottomWidth: 1, borderBottomColor: rule },
  totalRow: { flexDirection: "row", backgroundColor: shade, fontFamily: "Helvetica-Bold" },
  cell: { paddingVertical: 5, paddingHorizontal: 5 },
  right: { textAlign: "right" },
  item: { flexDirection: "row", justifyContent: "space-between", gap: 4 },
  itemLabel: { flex: 1, color: dim },
  subtotal: { flexDirection: "row", justifyContent: "space-between", marginTop: 2, paddingTop: 2, borderTopWidth: 0.5, borderTopColor: rule, fontFamily: "Helvetica-Bold" },
  net: { fontFamily: "Helvetica-Bold", fontSize: 10, textAlign: "right" },
  signatures: { flexDirection: "row", gap: 40, marginTop: 14 },
  signArea: { height: 62, justifyContent: "flex-end", paddingBottom: 2 },
  signImage: { maxHeight: 60, maxWidth: 200, objectFit: "contain", objectPosition: "left bottom" },
  signature: { borderTopWidth: 1, borderTopColor: ink, paddingTop: 4 },
  footer: { position: "absolute", bottom: 20, left: 32, right: 32, fontSize: 7, color: dim },
  signHere: { marginTop: 18, borderBottomWidth: 0.75, borderBottomColor: dim },
});

// Dubai time, where you are, so a report made late in the evening has the right date.
const signedFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Dubai" });
const generatedFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" });

function Items({ rows, total, totalLabel, empty }: { rows: { label: string; amount: string }[]; total: string; totalLabel: string; empty?: string }) {
  return (
    <>
      {rows.length ? (
        rows.map((row, i) => (
          <View key={i} style={styles.item}>
            <Text style={styles.itemLabel}>{printable(row.label)}</Text>
            <Text>{rupees(row.amount)}</Text>
          </View>
        ))
      ) : (
        <Text style={styles.small}>{empty}</Text>
      )}
      <View style={styles.subtotal}>
        <Text>{totalLabel}</Text>
        <Text>{rupees(total)}</Text>
      </View>
    </>
  );
}

function EmployeeRow({ row, index }: { row: PayrollReportRow; index: number }) {
  const owes = Number(row.advancePending) > 0;
  return (
    <View style={styles.row} wrap={false}>
      <Text style={[styles.cell, { width: COLUMNS.no }]}>{index + 1}</Text>
      <View style={[styles.cell, { width: COLUMNS.name }]}>
        <Text style={{ fontFamily: "Helvetica-Bold" }}>{printable(row.name)}</Text>
        <Text style={styles.small}>{printable(row.role)}</Text>
        <Text style={styles.small}>Paid by {row.paidBy.toLowerCase()}</Text>
      </View>
      <View style={[styles.cell, { width: COLUMNS.earnings }]}>
        <Items rows={row.earnings} total={row.gross} totalLabel="Gross" />
      </View>
      <View style={[styles.cell, { width: COLUMNS.deductions }]}>
        <Items rows={row.deductions} total={row.totalDeductions} totalLabel="Total" empty="No deductions" />
      </View>
      <Text style={[styles.cell, styles.net, { width: COLUMNS.net }]}>{rupees(row.net)}</Text>
      <Text style={[styles.cell, styles.right, { width: COLUMNS.pending }, owes ? { fontFamily: "Helvetica-Bold" } : { color: dim }]}>{owes ? rupees(row.advancePending) : "None"}</Text>
      <View style={[styles.cell, { flex: 1 }]}>
        <View style={styles.signHere} />
      </View>
    </View>
  );
}

/** One month's payroll on landscape A4: who gets what, every deduction, what's still owed, and a column to sign on receipt. */
export function renderPayrollReportPdf(report: PayrollReport): Promise<Buffer> {
  const period = periodLabel(report.month);
  const { totals } = report;
  return renderToBuffer(
    <Document title={`Payroll report ${period}`} author={printable(report.owner || report.household.name)}>
      <Page size="A4" orientation="landscape" style={styles.page}>
        <View style={styles.head} fixed>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.household}>{printable(report.household.name || report.owner || "Household payroll")}</Text>
            {report.household.address ? <Text style={styles.subtitle}>{printable(report.household.address)}</Text> : null}
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={styles.title}>Payroll report · {period}</Text>
            <Text style={[styles.subtitle, styles.right]}>
              {report.payment
                ? `Paid ${longDate(report.payment.date)} by ${report.payment.method.toLowerCase()}${report.payment.reference ? ` · ref ${printable(report.payment.reference)}` : ""}`
                : report.status === "Preview"
                  ? "Preview, payroll not run yet"
                  : report.status === "Test run"
                    ? "Test run, not approved or paid"
                    : `${report.status}, not paid yet`}
            </Text>
          </View>
        </View>

        {report.status === "Test run" ? (
          <View style={styles.preview}>
            <Text style={{ fontFamily: "Helvetica-Bold" }}>TEST RUN: not for handing out salaries</Text>
            <Text>A practice run to check the numbers. It hasn&apos;t been approved or paid. Make it the real run in the dashboard when it&apos;s right.</Text>
          </View>
        ) : null}

        {report.status === "Preview" ? (
          <View style={styles.preview}>
            <Text style={{ fontFamily: "Helvetica-Bold" }}>PREVIEW: not for handing out salaries</Text>
            <Text>
              Worked out from current pay, allowances and this month&apos;s advance repayments. Overtime, bonuses, unpaid days and other deductions are added after you run payroll.
            </Text>
          </View>
        ) : null}

        <View style={styles.people}>
          <View style={styles.person}>
            <Text style={styles.label}>Employer</Text>
            <Text style={styles.personName}>{printable(report.owner) || "–"}</Text>
          </View>
          <View style={styles.person}>
            <Text style={styles.label}>Salaries handed out in cash by</Text>
            <Text style={styles.personName}>{printable(report.wife) || "–"}</Text>
          </View>
        </View>

        <View style={styles.summary}>
          {[
            ["Staff", String(report.rows.length)],
            ["Gross", rupees(totals.gross)],
            ["Deductions", rupees(totals.deductions)],
            ["Net to pay", rupees(totals.net)],
            ["Cash to hand out", rupees(totals.cash)],
            ["Advances still pending", rupees(totals.advancePending)],
          ].map(([label, value]) => (
            <View key={label} style={styles.stat}>
              <Text style={styles.label}>{label}</Text>
              <Text style={styles.statValue}>{value}</Text>
            </View>
          ))}
        </View>

        <View style={styles.table}>
          <View style={styles.headRow} fixed>
            <Text style={[styles.cell, { width: COLUMNS.no }]}>#</Text>
            <Text style={[styles.cell, { width: COLUMNS.name }]}>Employee</Text>
            <Text style={[styles.cell, { width: COLUMNS.earnings }]}>Earnings</Text>
            <Text style={[styles.cell, { width: COLUMNS.deductions }]}>Deductions</Text>
            <Text style={[styles.cell, styles.right, { width: COLUMNS.net }]}>Net to pay</Text>
            <Text style={[styles.cell, styles.right, { width: COLUMNS.pending }]}>Advance pending</Text>
            <Text style={[styles.cell, { flex: 1 }]}>Received (signature)</Text>
          </View>
          {report.rows.map((row, i) => (
            <EmployeeRow key={i} row={row} index={i} />
          ))}
          <View style={styles.totalRow} wrap={false}>
            <Text style={[styles.cell, { width: COLUMNS.no + COLUMNS.name }]}>Total</Text>
            <Text style={[styles.cell, styles.right, { width: COLUMNS.earnings }]}>{rupees(totals.gross)}</Text>
            <Text style={[styles.cell, styles.right, { width: COLUMNS.deductions }]}>{rupees(totals.deductions)}</Text>
            <Text style={[styles.cell, styles.right, { width: COLUMNS.net }]}>{rupees(totals.net)}</Text>
            <Text style={[styles.cell, styles.right, { width: COLUMNS.pending }]}>{rupees(totals.advancePending)}</Text>
            <Text style={[styles.cell, { flex: 1 }]}> </Text>
          </View>
        </View>
        <Text style={[styles.small, { marginTop: 6 }]}>
          All amounts in Pakistani rupees (PKR). Advance pending is what each person still owes on advances after this month&apos;s repayment.
        </Text>

        <View style={styles.signatures} wrap={false}>
          <View style={{ flex: 1 }}>
            <View style={styles.signArea} />
            <View style={styles.signature}>
              <Text>Handed out by{report.wife ? ` ${printable(report.wife)}` : ""}</Text>
              <Text style={styles.small}>Date: {signedFormat.format(new Date(report.generatedAt))}</Text>
            </View>
          </View>
          <View style={{ flex: 1 }}>
            <View style={styles.signArea}>
              {/* eslint-disable-next-line jsx-a11y/alt-text -- a PDF image has no alt text; the name is printed below it */}
              {report.signature ? <Image src={report.signature} style={styles.signImage} /> : null}
            </View>
            <View style={styles.signature}>
              <Text>Checked by{report.owner ? ` ${printable(report.owner)}` : ""}</Text>
              <Text style={styles.small}>{report.signature ? `Date: ${signedFormat.format(new Date(report.generatedAt))} · signed digitally` : "Date:"}</Text>
            </View>
          </View>
        </View>

        <Text style={styles.footer} fixed>
          Generated {generatedFormat.format(new Date(report.generatedAt))} (Dubai time)
        </Text>
      </Page>
    </Document>,
  );
}
