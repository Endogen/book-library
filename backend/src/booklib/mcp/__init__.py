"""The Codex MCP server: tools, resources and prompts over the same services as the REST API.

``mount.mount_mcp(app)`` serves it at ``/mcp`` (streamable HTTP); ``booklib.mcp_stdio`` runs it
over stdio. Tools are thin adapters: they validate arguments, call ``booklib.services`` and shape
the reply (``reply.reply``); no business logic lives here.
"""
