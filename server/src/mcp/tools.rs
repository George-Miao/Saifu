use std::sync::LazyLock;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::http::{Method, Request, StatusCode, header};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tower::ServiceExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Tool {
    name: &'static str,
    description: &'static str,
    input_schema: Schema,
    annotations: Value,

    #[serde(skip)]
    method: Method,

    #[serde(skip)]
    path: &'static str,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Schema {
    r#type: &'static str,
    properties: Value,
    required: Vec<&'static str>,
    additional_properties: bool,
}

fn tool(
    name: &'static str,
    method: Method,
    path: &'static str,
    description: &'static str,
    required: &[&'static str],
    mut properties: Value,
) -> Tool {
    let mut required = required.to_vec();
    if path.contains("{id}") {
        required.push("id");
        properties["id"] = json!({"type":"string","pattern":"^[a-zA-Z0-9:_-]+$"});
    }
    if path.contains("{month}") {
        required.push("month");
        properties["month"] = json!({"type":"string","pattern":"^[0-9]{4}-[0-9]{2}$"});
    }
    let read = method == Method::GET || path == "/api/banks/rules/matches";
    let external = !read && (path == "/api/banks" || path.starts_with("/api/banks/{id}"));
    Tool {
        name,
        description,
        input_schema: Schema {
            r#type: "object",
            properties,
            required,
            additional_properties: false,
        },
        annotations: json!({"readOnlyHint":read,"destructiveHint":!read,"openWorldHint":external}),
        method,
        path,
    }
}

// The catalog fixes both method and destination. Client URLs and authentication
// headers never reach the application router.
pub(super) static TOOLS: LazyLock<Vec<Tool>> = LazyLock::new(|| {
    let text = json!({"type":"string"});
    let flag = json!({"type":"boolean"});
    let date = json!({"type":"string","format":"date"});
    let amount = json!({"type":"integer","minimum":1,"description":"USD cents"});
    let limit = json!({"type":"integer","minimum":0,"description":"Monthly amount in USD cents"});
    let emoji = json!({"type":"string","description":"One emoji"});
    let group = json!({"name":text,"categories":{"type":"array","items":text,"minItems":1,"uniqueItems":true},"unassigned":limit});
    let classification =
        json!({"type":"string","enum":["expense","refund","income","transfer","duplicate"]});
    let rule = || json!({"merchant":text,"exact":flag,"kind":classification,"category":text,"nickname":text});
    let matching = json!({
        "days":{"type":"integer","minimum":0,"maximum":31,"description":"Days either side of the due date"},
        "amount":{"type":"string","enum":["exact","range","any"],"description":"Range requires both min and max in cents"},
        "min":amount,"max":amount,
        "name":{"type":"string","enum":["exact","partial","any"]},
        "pattern":{"type":"string","description":"Defaults to the bill name; omit for any name"}
    });
    let criteria = json!({"type":"object","properties":matching,"additionalProperties":false});
    let token = json!({"token":{"type":"string","writeOnly":true,"description":"Single-use SimpleFIN setup token"}});
    let accounts = json!({
        "accounts":{
            "type":"object","minProperties":1,"description":"Map of local account IDs to their new settings",
            "additionalProperties":{
                "type":"object","required":["selected","type"],"additionalProperties":false,
                "properties":{
                    "selected":flag,
                    "type":{"type":"string","enum":["checking","savings","credit","loan","investment","other"]},
                    "replace":{"type":"string","description":"Old local account ID whose history to continue"}
                }
            }
        }
    });
    vec![
        tool(
            "get_session",
            Method::GET,
            "/api/session",
            "Get today's date and application defaults. No credentials are returned.",
            &[],
            json!({}),
        ),
        tool(
            "get_month",
            Method::GET,
            "/api/month?month={month}",
            "Get the month's transactions, bills, match candidates, categories, budgets and groups. Bank items have a bank field. Amounts are positive cents; use kind for direction. A paid bill has a dueDate as well as a posting date.",
            &[],
            json!({}),
        ),
        tool(
            "category_history",
            Method::GET,
            "/api/categories/history?month={month}",
            "Get monthly category spending net of refunds for the selected calendar year and four prior years.",
            &[],
            json!({}),
        ),
        tool(
            "set_budget",
            Method::POST,
            "/api/categories",
            "Set a category's monthly limit. Creates the category if needed and preserves its emoji unless supplied.",
            &["name", "limit"],
            json!({"name":text,"limit":limit,"emoji":emoji}),
        ),
        tool(
            "save_category",
            Method::PUT,
            "/api/categories",
            "Create a category, or supply previous to edit or rename it everywhere. Omitting emoji resets its icon. Omitting limit preserves the budget.",
            &["name"],
            json!({"name":text,"previous":text,"emoji":emoji,"limit":limit}),
        ),
        tool(
            "delete_category",
            Method::DELETE,
            "/api/categories",
            "Delete a category and its budget. Move all transactions, rules and bills to an existing replacement, or use an empty string for Uncategorized. Removes the group and its unassigned budget if this is its last member.",
            &["name", "replacement"],
            json!({"name":text,"replacement":text}),
        ),
        tool(
            "create_group",
            Method::POST,
            "/api/category-groups",
            "Group existing categories and optionally add an unassigned budget.",
            &["name", "categories"],
            group.clone(),
        ),
        tool(
            "update_group",
            Method::PUT,
            "/api/category-groups/{id}",
            "Replace a group's name, full membership and unassigned monthly budget.",
            &["name", "categories", "unassigned"],
            group,
        ),
        tool(
            "dissolve_group",
            Method::DELETE,
            "/api/category-groups/{id}",
            "Remove a group and its unassigned budget, keeping its categories.",
            &[],
            json!({}),
        ),
        tool(
            "add_entry",
            Method::POST,
            "/api/entries",
            "Add a manual transaction or one-off bill. Use an empty category for income. Use createCategory for a new category.",
            &["name", "kind", "amount", "date", "category"],
            json!({
                "name":text,"kind":{"type":"string","enum":["expense","income","bill"]},
                "amount":amount,"date":date,"category":text,"createCategory":flag,"emoji":emoji
            }),
        ),
        tool(
            "categorize_entry",
            Method::PUT,
            "/api/entries/{id}/category",
            "Change a manual entry's category using its numeric ID as a string.",
            &["category"],
            json!({"category":text}),
        ),
        tool(
            "review_entry",
            Method::PUT,
            "/api/entries/{id}/review",
            "Set the review state of one manual transaction.",
            &["reviewed"],
            json!({"reviewed":flag}),
        ),
        tool(
            "pay_bill",
            Method::PUT,
            "/api/entries/{id}/pay",
            "Record payment of a one-off bill by its entry ID.",
            &["paidOn"],
            json!({"paidOn":date}),
        ),
        tool(
            "skip_bill",
            Method::PUT,
            "/api/entries/{id}/skip",
            "Skip a one-off unpaid bill by its entry ID.",
            &[],
            json!({}),
        ),
        tool(
            "list_schedules",
            Method::GET,
            "/api/schedules",
            "List recurring bills, matching settings and suggested recurrings.",
            &[],
            json!({}),
        ),
        tool(
            "create_schedule",
            Method::POST,
            "/api/schedules",
            "Create a recurring bill, including one from a suggestion.",
            &["name", "amount", "category", "start", "frequency"],
            json!({
                "name":text,"amount":amount,"category":text,"start":date,"emoji":emoji,
                "frequency":{"type":"string","enum":["weekly","biweekly","monthly","quarterly","yearly"]},
                "matching":criteria
            }),
        ),
        tool(
            "change_schedule",
            Method::PUT,
            "/api/schedules/{id}",
            "Pause, resume, archive or edit a recurring series by schedule ID. Edit requires the expected amount in cents and optionally replaces matching criteria. Recorded payments and confirmed links keep their original amounts.",
            &["action"],
            json!({
                "action":{"type":"string","enum":["pause","resume","archive","edit"]},
                "amount":amount,"matching":criteria
            }),
        ),
        tool(
            "set_schedule_matching",
            Method::PUT,
            "/api/schedules/{id}/matching",
            "Replace recurring matching criteria. Omitted criteria revert to defaults.",
            &[],
            matching,
        ),
        tool(
            "categorize_occurrence",
            Method::PUT,
            "/api/schedules/{id}/category",
            "Change one recurring bill's category using its scheduleID:dueDate occurrence ID.",
            &["category"],
            json!({"category":text}),
        ),
        tool(
            "review_occurrence",
            Method::PUT,
            "/api/schedules/{id}/review",
            "Set the review state of one paid recurring occurrence.",
            &["reviewed"],
            json!({"reviewed":flag}),
        ),
        tool(
            "pay_occurrence",
            Method::PUT,
            "/api/schedules/{id}/pay",
            "Record payment of a recurring occurrence by its scheduleID:dueDate ID.",
            &["paidOn"],
            json!({"paidOn":date}),
        ),
        tool(
            "skip_occurrence",
            Method::PUT,
            "/api/schedules/{id}/skip",
            "Skip one unpaid recurring occurrence by its scheduleID:dueDate ID.",
            &[],
            json!({}),
        ),
        tool(
            "list_accounts",
            Method::GET,
            "/api/banks",
            "Get bank connections, status, account IDs, selections, balances, pending transactions and balance history.",
            &[],
            json!({}),
        ),
        tool(
            "connect_bank",
            Method::POST,
            "/api/banks",
            "Connect SimpleFIN with a new setup token. Only use a trusted client with private input.",
            &["token"],
            token.clone(),
        ),
        tool(
            "reconnect_bank",
            Method::POST,
            "/api/banks/{id}/reconnect",
            "Reconnect a bank connection by ID using a new SimpleFIN setup token.",
            &["token"],
            token,
        ),
        tool(
            "disconnect_bank",
            Method::DELETE,
            "/api/banks/{id}",
            "Disconnect the bank connection by ID, retaining imported history.",
            &[],
            json!({}),
        ),
        tool(
            "sync_bank",
            Method::POST,
            "/api/banks/{id}/sync",
            "Request a refresh for this bank connection. Uses the provider's daily quota.",
            &[],
            json!({}),
        ),
        tool(
            "import_history",
            Method::POST,
            "/api/banks/{id}/backfill",
            "Import earlier history for selected accounts on this bank connection.",
            &["since"],
            json!({"since":date}),
        ),
        tool(
            "update_accounts",
            Method::PUT,
            "/api/banks/{id}/accounts",
            "Use the connection ID and settings for the accounts to change. Can select, deselect, retype or replace accounts.",
            &["accounts"],
            accounts,
        ),
        tool(
            "classify_transaction",
            Method::PUT,
            "/api/banks/items/{id}",
            "Change an imported transaction's type and category. Use an empty category for uncategorized, income, transfer or duplicate.",
            &["kind", "category"],
            json!({"kind":classification,"category":text}),
        ),
        tool(
            "review_transaction",
            Method::PUT,
            "/api/banks/items/{id}/review",
            "Mark an imported bank transaction reviewed or unreviewed.",
            &["reviewed"],
            json!({"reviewed":flag}),
        ),
        tool(
            "match_transaction",
            Method::PUT,
            "/api/banks/items/{id}/match",
            "Link a bank item to a candidate from get_month (other is required for link), or restore automatic matching.",
            &["action"],
            json!({"action":{"type":"string","enum":["link","automatic"]},"other":text}),
        ),
        tool(
            "unmatch_transaction",
            Method::DELETE,
            "/api/banks/items/{id}/match",
            "Undo a match and suppress automatic pairing of this bank transaction.",
            &[],
            json!({}),
        ),
        tool(
            "list_rules",
            Method::GET,
            "/api/banks/rules",
            "List rules in priority order and available categories.",
            &[],
            json!({}),
        ),
        tool(
            "create_rule",
            Method::POST,
            "/api/banks/rules",
            "Create a rule and immediately apply it to all matching bank transactions, replacing prior classifications. Only expenses and refunds take categories.",
            &["merchant", "exact", "kind"],
            rule(),
        ),
        tool(
            "update_rule",
            Method::PUT,
            "/api/banks/rules/{id}",
            "Edit a rule and immediately apply it to all matching bank transactions, replacing prior classifications. Omitted category and nickname are cleared. Only expenses and refunds take categories.",
            &["merchant", "exact", "kind"],
            rule(),
        ),
        tool(
            "set_rule_nickname",
            Method::PUT,
            "/api/banks/rules/{id}/nickname",
            "Set a nickname for all matching transactions, or clear it using an empty string.",
            &["nickname"],
            json!({"nickname":text}),
        ),
        tool(
            "matching_transactions",
            Method::POST,
            "/api/banks/rules/matches",
            "List transactions affected by an exact or partial rule without saving it. Supply the current rule ID as editing when changing a rule.",
            &["merchant", "exact", "kind"],
            json!({"merchant":text,"exact":flag,"kind":classification,"editing":text}),
        ),
        tool(
            "delete_rule",
            Method::DELETE,
            "/api/banks/rules/{id}",
            "Remove a rule by ID. Existing classifications are unchanged.",
            &[],
            json!({}),
        ),
    ]
});

#[derive(Deserialize)]
struct Call {
    name: String,

    #[serde(default)]
    arguments: Map<String, Value>,
}

impl Tool {
    fn request(&self, mut args: Map<String, Value>) -> Result<Request<Body>, &'static str> {
        let schema = &self.input_schema;
        if args.keys().any(|key| schema.properties.get(key).is_none())
            || schema.required.iter().any(|key| !args.contains_key(*key))
        {
            return Err("Missing or unexpected tool arguments");
        }
        let mut request = Request::builder().method(self.method.clone());
        if let Some(id) = args.remove("id") {
            let id = id
                .as_str()
                .filter(|s| {
                    !s.is_empty()
                        && s.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"-_:".contains(&b))
                })
                .ok_or("Invalid ID")?;
            request = request.uri(self.path.replace("{id}", id));
        } else if let Some(month) = args.remove("month") {
            let month = month
                .as_str()
                .filter(|s| {
                    s.len() == 7
                        && s.bytes().enumerate().all(|(i, b)| {
                            if i == 4 {
                                b == b'-'
                            } else {
                                b.is_ascii_digit()
                            }
                        })
                })
                .ok_or("Use YYYY-MM")?;
            request = request.uri(self.path.replace("{month}", month));
        } else {
            request = request.uri(self.path);
        }
        let body =
            if self.method == Method::GET || (self.method == Method::DELETE && args.is_empty()) {
                Body::empty()
            } else {
                request = request.header(header::CONTENT_TYPE, "application/json");
                // The web selection endpoint takes an account ID map as its entire body.
                let body = args.remove("accounts").unwrap_or(Value::Object(args));
                Body::from(serde_json::to_vec(&body).expect("JSON arguments"))
            };
        request.body(body).map_err(|_| "Invalid tool parameters")
    }
}

pub(super) async fn call(api: Router, params: Value) -> Result<Value, &'static str> {
    let call: Call =
        serde_json::from_value(params).map_err(|_| "Expected a tool name and arguments object")?;
    let tool = TOOLS
        .iter()
        .find(|tool| tool.name == call.name)
        .ok_or("Unknown tool")?;
    let request = tool.request(call.arguments)?;
    let response = api
        .oneshot(request)
        .await
        .expect("infallible application router");
    let status = response.status();
    let bytes = to_bytes(response.into_body(), usize::MAX)
        .await
        .map_err(|_| "Could not read the application response")?;
    let text = if status == StatusCode::NO_CONTENT {
        "Saved"
    } else if bytes.is_empty() {
        status.canonical_reason().unwrap_or("Request failed")
    } else {
        std::str::from_utf8(&bytes).map_err(|_| "Expected a text or JSON response")?
    };
    Ok(json!({"content":[{"type":"text","text":text}],"isError":!status.is_success()}))
}
