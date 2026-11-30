import type { PoolClient } from "pg";
export async function dashboard(c:PoolClient,timezone:string,from:string,to:string) {
  const {rows:[window]}=await c.query(`SELECT current_timestamp AT TIME ZONE $1 AS local,
    ($2::date-($3::date-$2::date+1))::text AS previous_from, ($2::date-1)::text AS previous_to`,[timezone,from,to]);
  async function period(start:string,end:string) {
    const args=[start,end,timezone];
    const cohort=(await c.query(`SELECT l.id, EXISTS(SELECT 1 FROM sales s WHERE s.lead=l.id AND NOT s.cancelled AND s.closed <= $2::date) AS converted
      FROM leads l WHERE NOT l.test AND (l.created AT TIME ZONE $3)::date BETWEEN $1::date AND $2::date`,args)).rows;
    const rows=(await c.query(`SELECT s.id,s.amount,s.closed::text,l.name,l.channel,l.campaign,f.title AS form,s.owner,
      greatest(0,s.closed-(l.created AT TIME ZONE $3)::date) AS days,
      coalesce((SELECT sum(p.amount) FROM payments p WHERE p.sale=s.id AND p.paid <= $2::date),0) AS paid
      FROM sales s JOIN leads l ON (l.org,l.id)=(s.org,s.lead) LEFT JOIN forms f ON (f.org,f.id)=(l.org,l.form_id)
      WHERE NOT s.cancelled AND NOT l.test AND s.closed BETWEEN $1::date AND $2::date ORDER BY s.closed DESC,s.id`,args)).rows;
    const receipts=(await c.query(`SELECT p.id,p.amount,p.paid::text,l.name,p.sale,p.source FROM payments p
      JOIN sales s ON (s.org,s.id)=(p.org,p.sale) JOIN leads l ON (l.org,l.id)=(s.org,s.lead)
      WHERE NOT l.test AND p.paid BETWEEN $1::date AND $2::date ORDER BY p.paid DESC,p.id`,args.slice(0,2))).rows;
    const {rows:[open]}=await c.query(`SELECT count(*)::int AS count FROM opportunities o JOIN stages st ON (st.org,st.id)=(o.org,o.stage)
      JOIN leads l ON (l.org,l.id)=(o.org,o.lead) WHERE st.kind='open' AND NOT l.test AND (o.created AT TIME ZONE $3)::date BETWEEN $1::date AND $2::date`,args);
    const sum=(entries:typeof rows)=>entries.reduce((acc,r)=>acc+Number(r.amount),0);
    const sold=sum(rows);
    return {leads:cohort.length,open:open.count,closed:rows.length,sold,received:sum(receipts),pending:rows.reduce((acc,r)=>acc+Number(r.amount)-Number(r.paid),0),
      captured:sum(rows.filter(r=>["Formulário","Webhook"].includes(r.channel))),
      conversion:cohort.length?cohort.filter(r=>r.converted).length/cohort.length:0,
      ticket:rows.length?sold/rows.length:0,days:rows.length?rows.reduce((acc,r)=>acc+r.days,0)/rows.length:0,rows,receipts};
  }
  return {from,to,previousFrom:window.previous_from,previousTo:window.previous_to,current:await period(from,to),previous:await period(window.previous_from,window.previous_to)};
}
