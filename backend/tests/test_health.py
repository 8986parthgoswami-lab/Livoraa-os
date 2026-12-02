from fastapi.testclient import TestClient


def test_liveness_ok_without_database(client: TestClient) -> None:
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "service": "livoraa-os-api"}


def test_readiness_reports_503_when_database_unreachable(client: TestClient) -> None:
    res = client.get("/api/health/ready")
    assert res.status_code == 503
    assert res.json() == {"status": "unavailable", "database": "unavailable"}


def test_readiness_response_leaks_no_connection_details(client: TestClient) -> None:
    body = client.get("/api/health/ready").text
    for fragment in ("postgresql", "127.0.0.1", "password", "test:test"):
        assert fragment not in body
