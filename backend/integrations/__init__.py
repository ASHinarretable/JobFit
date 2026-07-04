"""
integrations — outbound connectors (Gmail, etc.).

Kept dependency-light on purpose: we call provider REST APIs with httpx and a
user-supplied OAuth token rather than pulling in heavy vendor SDKs.
"""
