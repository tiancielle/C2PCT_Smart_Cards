
import uuid
import pytest
from fastapi.testclient import TestClient

def test_create_group_returns_201_and_join_code(client: TestClient):
    response = client.post("/api/groups")
    assert response.status_code == 201
    body = response.json()
    assert "group_id" in body
    assert "join_code" in body
    assert len(body["join_code"]) == 6
