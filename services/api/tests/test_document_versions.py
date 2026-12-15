from fastapi.testclient import TestClient

from app.services import document_service
from tests.conftest import auth_headers

DOC = {"name": "pieza", "folder": "obras", "data": {"schemaVersion": 1, "entities": []}}


def test_each_version_copies_the_saved_document(client: TestClient) -> None:
    h = auth_headers(client, "a@x.com")
    doc_id = client.post("/documents", json=DOC, headers=h).json()["id"]

    first = client.post(f"/documents/{doc_id}/versions", headers=h)
    assert first.status_code == 201
    assert first.json()["number"] == 1

    client.put(
        f"/documents/{doc_id}",
        json={"name": "pieza", "folder": "obras", "data": {"schemaVersion": 1, "entities": [1]}},
        headers=h,
    )
    assert client.post(f"/documents/{doc_id}/versions", headers=h).json()["number"] == 2

    listed = client.get(f"/documents/{doc_id}/versions", headers=h)
    assert listed.status_code == 200
    assert [v["number"] for v in listed.json()] == [2, 1]
    assert "data" not in listed.json()[0]

    v1 = client.get(f"/documents/{doc_id}/versions/1", headers=h).json()
    assert v1["data"]["entities"] == []
    assert v1["name"] == "pieza"
    assert v1["folder"] == "obras"
    assert client.get(f"/documents/{doc_id}/versions/2", headers=h).json()["data"]["entities"] == [1]
    assert client.get(f"/documents/{doc_id}/versions/9", headers=h).status_code == 404


def test_versions_belong_to_the_owner_and_go_with_the_document(client: TestClient) -> None:
    ha = auth_headers(client, "a@x.com")
    hb = auth_headers(client, "b@x.com")
    doc_id = client.post("/documents", json=DOC, headers=ha).json()["id"]
    client.post(f"/documents/{doc_id}/versions", headers=ha)

    assert client.post(f"/documents/{doc_id}/versions", headers=hb).status_code == 404
    assert client.get(f"/documents/{doc_id}/versions", headers=hb).status_code == 404
    assert client.get(f"/documents/{doc_id}/versions/1", headers=hb).status_code == 404
    assert client.post("/documents/nope/versions", headers=ha).status_code == 404

    assert client.delete(f"/documents/{doc_id}", headers=ha).status_code == 204
    assert client.get(f"/documents/{doc_id}/versions", headers=ha).status_code == 404


def test_versions_do_not_count_for_the_plan_limit(client: TestClient) -> None:
    h = auth_headers(client, "a@x.com")
    doc_id = client.post("/documents", json=DOC, headers=h).json()["id"]
    for _ in range(5):
        client.post(f"/documents/{doc_id}/versions", headers=h)
    assert len(client.get("/documents", headers=h).json()) == 1


def test_only_the_last_versions_are_kept(client: TestClient, monkeypatch) -> None:
    monkeypatch.setattr(document_service, "MAX_VERSIONS", 3)
    h = auth_headers(client, "a@x.com")
    doc_id = client.post("/documents", json=DOC, headers=h).json()["id"]
    for _ in range(5):
        client.post(f"/documents/{doc_id}/versions", headers=h)
    assert [v["number"] for v in client.get(f"/documents/{doc_id}/versions", headers=h).json()] == [5, 4, 3]
    assert client.post(f"/documents/{doc_id}/versions", headers=h).json()["number"] == 6
