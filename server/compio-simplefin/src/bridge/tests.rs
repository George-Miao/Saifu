use super::*;

#[test]
fn setup_tokens_only_target_literal_bridge_claim_paths() {
    for host in ["bridge.simplefin.org", "beta-bridge.simplefin.org"] {
        let url = format!("https://{host}/simplefin/claim/sample-v2_1");
        let token = BASE64_STANDARD.encode(&url);
        assert_eq!(claim_url(&format!(" {token}\n")).unwrap(), url);
    }

    for url in [
        "http://bridge.simplefin.org/simplefin/claim/key",
        "https://bridge.simplefin.org.other.test/simplefin/claim/key",
        "https://bridge.simplefin.org@other.test/simplefin/claim/key",
        "https://user:pass@bridge.simplefin.org/simplefin/claim/key",
        "https://bridge.simplefin.org:444/simplefin/claim/key",
        "https://bridge.simplefin.org/simplefin/claim/",
        "https://bridge.simplefin.org/simplefin/claim/..",
        "https://bridge.simplefin.org/simplefin/claim/%2e%2e",
        "https://bridge.simplefin.org/simplefin/claim/key/other",
        "https://bridge.simplefin.org/simplefin/claim/key?next=elsewhere",
        "https://bridge.simplefin.org/simplefin/claim/key#fragment",
        "https://bridge.simplefin.org/simplefin/claim/key\r\n",
    ] {
        assert_eq!(
            claim_url(&BASE64_STANDARD.encode(url)),
            Err(Error::InvalidToken)
        );
    }
    assert_eq!(claim_url("not a token"), Err(Error::InvalidToken));
}

#[test]
fn malformed_access_credentials_or_authorities_are_rejected() {
    for url in [
        "https://bridge.simplefin.org/simplefin",
        "http://user:pass@bridge.simplefin.org/simplefin",
        "https://:pass@bridge.simplefin.org/simplefin",
        "https://user:@bridge.simplefin.org/simplefin",
        "https://user:pass@bridge.simplefin.org:8443/simplefin",
        "https://user:pass@evil.test@bridge.simplefin.org/simplefin",
        "https://user:pass@bridge.simplefin.org.evil.test/simplefin",
        "https://user:pass@127.0.0.1/simplefin",
        "https://user:pass@bridge.simplefin.org/../simplefin",
        "https://user:pass@bridge.simplefin.org/simplefin?version=1",
        "https://user:pass@bridge.simplefin.org/simplefin#anything",
        "https://user:pass\n@bridge.simplefin.org/simplefin",
    ] {
        assert!(Access::parse(url).is_none());
    }
}

#[test]
fn fetch_uses_sensitive_basic_header_and_an_uncredentialed_v2_url() {
    let access = Access::parse("https://user:pass@beta-bridge.simplefin.org/simplefin").unwrap();
    let public = Request {
        start: 5,
        end: 5 + MAX_WINDOW,
        pending: true,
    };
    let request = access.accounts(public).unwrap().build();
    let authorization = &request.headers()["authorization"];
    assert!(authorization.is_sensitive());
    assert_eq!(authorization, "Basic dXNlcjpwYXNz");
    let url = request.url();
    assert_eq!(url.username(), "");
    assert_eq!(url.password(), None);
    assert_eq!(url.path(), "/simplefin/accounts");
    assert_eq!(
        url.as_str(),
        format!("https://beta-bridge.simplefin.org{public}")
    );
    let params = url
        .query_pairs()
        .collect::<std::collections::HashMap<_, _>>();
    assert_eq!(params["version"], "2");
    assert_eq!(params["pending"], "1");
    assert_eq!(params["start-date"], "5");
    assert_eq!(params["end-date"], "7776005");
    assert!(!params.contains_key("account"));
    let posted_only = Access::parse("https://user:pass@bridge.simplefin.org/simplefin")
        .unwrap()
        .accounts(Request {
            start: 5,
            end: 50,
            pending: false,
        })
        .unwrap()
        .build();
    assert!(
        !posted_only
            .url()
            .query_pairs()
            .any(|(key, _)| key == "pending")
    );
}

#[test]
fn empty_reversed_and_overlong_ranges_fail_before_sending() {
    for (start, end) in [(1, 1), (2, 1), (1, MAX_WINDOW + 2), (i64::MIN, i64::MAX)] {
        let access = Access::parse("https://user:pass@bridge.simplefin.org/simplefin").unwrap();
        assert!(matches!(
            access.accounts(Request {
                start,
                end,
                pending: true
            }),
            Err(Error::InvalidWindow)
        ));
    }
}

#[test]
fn partial_http_bodies_and_redirects_are_not_successful_feeds() {
    for status in [204, 206, 301, 302, 307, 308, 503] {
        assert_eq!(check_status(status), Err(Error::Unavailable));
    }
    assert_eq!(check_status(402), Err(Error::PaymentRequired));
    assert_eq!(check_status(403), Err(Error::AccessDenied));
    assert_eq!(check_status(429), Err(Error::RateLimited));
}
