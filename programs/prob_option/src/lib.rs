use anchor_lang::prelude::*;

declare_id!("8PyY684WKrUJnx4mztLt1a8PVvP23TyoCk9sbfrm65qQ");

#[program]
pub mod prob_option {
    use super::*;

    pub fn initialize_placeholder(_ctx: Context<InitializePlaceholder>) -> Result<()> {
        Ok(())
    }
}

#[derive(Accounts)]
pub struct InitializePlaceholder {}
