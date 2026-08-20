import express from "express";

const app = express();
const port = 4010;

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const styles = `
body { font-family: Georgia, serif; margin: 24px; }
table { border-collapse: collapse; width: 720px; }
td { border: 1px solid #bbb; padding: 10px; }
.banner { background: #f4efe7; }
.error { color: #9f1d1d; font-weight: bold; }
`;

app.get("/", (_req, res) => {
  res.send(`
  <html>
  <head><style>${styles}</style><title>Legacy Member Servicing</title></head>
  <body>
    <table>
      <tr><td class="banner" colspan="2"><h2>Member Lookup</h2></td></tr>
      <tr><td>ID</td><td>
        <form method="GET" action="/member">
          <input aria-label="Member ID" name="memberId" />
          <button type="submit">Lookup</button>
        </form>
      </td></tr>
    </table>
  </body>
  </html>
  `);
});

app.get("/member", async (req, res) => {
  const id = String(req.query.memberId ?? "");
  if (id === "timeout") {
    await new Promise((r) => setTimeout(r, 2200));
  }

  if (id === "00000") {
    res.send(`
    <html><head><style>${styles}</style><title>Lookup Result</title></head><body>
      <table><tr><td class="error">Record not found</td></tr>
      <tr><td><a href="/">Return</a></td></tr></table>
    </body></html>
    `);
    return;
  }

  if (id === "99999") {
    res.send(`
    <html><head><style>${styles}</style><title>Lookup Result</title></head><body>
      <table><tr><td class="error">Permission denied</td></tr>
      <tr><td><a href="/">Return</a></td></tr></table>
    </body></html>
    `);
    return;
  }

  const balance = id === "12345" ? "$1,240.77" : "$88.01";

  res.send(`
  <html>
  <head><style>${styles}</style><title>Member Detail</title></head>
  <body>
    <table>
      <tr><td colspan="2"><h3>Member ${id}</h3></td></tr>
      <tr><td>Savings Balance</td><td><span id="balance-value">${balance}</span></td></tr>
      <tr><td colspan="2"><a href="/member/${id}/subaccount">Open Sub-Account</a></td></tr>
    </table>
  </body>
  </html>
  `);
});

app.get("/member/:id/subaccount", (req, res) => {
  const id = req.params.id;
  res.send(`
  <html><head><style>${styles}</style><title>Open Sub-Account</title></head><body>
    <table>
      <tr><td colspan="2"><h3>Open Sub-Account for ${id}</h3></td></tr>
      <tr><td>Type</td><td>
        <form method="POST" action="/member/${id}/subaccount/confirm">
          <select name="accountType"><option>Savings</option><option>Holiday</option></select>
      </td></tr>
      <tr><td>Deposit</td><td><input name="amount" aria-label="Deposit Amount" value="25"/></td></tr>
      <tr><td colspan="2"><button type="submit">Confirm Open</button></td></tr>
        </form>
    </table>
  </body></html>
  `);
});

app.post("/member/:id/subaccount/confirm", (req, res) => {
  const id = req.params.id;
  res.send(`
  <html><head><style>${styles}</style><title>Confirmation</title></head><body>
    <table>
      <tr><td><strong>Confirmation</strong></td></tr>
      <tr><td>Sub-account opened for member ${id}.</td></tr>
      <tr><td><a href="/">Return Home</a></td></tr>
    </table>
  </body></html>
  `);
});

app.listen(port, () => {
  process.stdout.write(`Legacy app listening on http://localhost:${port}\n`);
});
